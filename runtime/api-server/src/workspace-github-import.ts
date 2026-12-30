import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as tar from "tar";

const MAX_TARBALL_BYTES = 500 * 1024 * 1024 * 1024; // 500 GB
const MAX_ARCHIVE_ENTRIES = 100_000; // generous limit
const MAX_EXTRACTED_BYTES = 500 * 1024 * 1024 * 1024; // 500 GB

export interface GithubRepositoryRef {
  owner: string;
  repo: string;
  ref: string;
  subPath: string;
}

export class GithubRepositoryImportError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "GithubRepositoryImportError";
    this.statusCode = statusCode;
  }
}

export interface ExtractedGithubRepository {
  repoRoot: string;
  contentRoot: string;
  cleanup: () => void;
}

function invalidRef(message: string): never {
  throw new GithubRepositoryImportError(400, message);
}

function assertSafeRef(ref: GithubRepositoryRef): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(ref.owner) || ref.owner === "." || ref.owner === "..") {
    invalidRef("invalid GitHub owner");
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(ref.repo) || ref.repo === "." || ref.repo === "..") {
    invalidRef("invalid GitHub repository");
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(ref.ref) || ref.ref.startsWith("/") || ref.ref.endsWith("/")) {
    invalidRef(`invalid git ref "${ref.ref}"`);
  }
  if (ref.subPath && !isSafeRelativePath(ref.subPath)) {
    invalidRef("path traversal not allowed in GitHub content path");
  }
}

function isSafeRelativePath(value: string): boolean {
  if (value.startsWith("/") || value.includes("\\")) {
    return false;
  }
  const parts = value.split("/");
  return parts.every((part) => part.length > 0 && part !== "." && part !== "..");
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return invalidRef("invalid URL encoding in GitHub URL");
  }
}

export function parseGithubRepositoryRef(rawUrl: string, refOverride?: string): GithubRepositoryRef {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return invalidRef("not a valid GitHub URL");
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.hostname.toLowerCase() !== "github.com" ||
    url.username ||
    url.password ||
    url.port
  ) {
    return invalidRef("not a github.com URL (expected https://github.com/owner/repo)");
  }

  const parts = url.pathname.split("/").filter(Boolean).map(decodeSegment);
  const owner = parts[0];
  const repo = parts[1]?.replace(/\.git$/i, "");
  if (!owner || !repo) {
    return invalidRef("github URL is missing owner/repo");
  }

  const kind = parts[2];
  const refInUrl = parts[3];
  let subPath = parts.slice(4).join("/");
  if (kind === "blob") {
    subPath = subPath.replace(/\/?SKILL\.md$/i, "");
    if (/\.[a-z0-9]+$/i.test(subPath)) {
      subPath = subPath.replace(/\/[^/]+$/, "");
    }
  } else if (kind && kind !== "tree") {
    return invalidRef(`unsupported github URL segment "${kind}" (use /tree/ or /blob/)`);
  }

  const ref = refOverride?.trim() || refInUrl || "HEAD";
  const result = { owner, repo, ref, subPath: subPath.replace(/^\/+|\/+$/g, "") };
  assertSafeRef(result);
  return result;
}

export function canonicalGithubSourceId(ref: GithubRepositoryRef, contentPath: string): string {
  assertSafeRef(ref);
  const normalizedPath = contentPath.replace(/^\/+|\/+$/g, "");
  if (normalizedPath && !isSafeRelativePath(normalizedPath)) {
    invalidRef("path traversal not allowed in GitHub content path");
  }
  const repositoryPath = `${ref.owner.toLowerCase()}/${ref.repo.replace(/\.git$/i, "").toLowerCase()}`;
  return `github:${repositoryPath}${normalizedPath ? `/${normalizedPath}` : ""}`;
}

export async function downloadGithubRepositoryArchive(ref: GithubRepositoryRef): Promise<Buffer> {
  assertSafeRef(ref);
  const url = `https://codeload.github.com/${ref.owner}/${ref.repo}/tar.gz/${ref.ref}`;
  let response: Response;
  try {
    response = await fetch(url, { redirect: "follow" });
  } catch (error) {
    throw new GithubRepositoryImportError(
      502,
      `failed to reach GitHub: ${error instanceof Error ? error.message : error}`,
    );
  }
  if (response.status === 404) {
    throw new GithubRepositoryImportError(404, `repo or ref not found: ${ref.owner}/${ref.repo}@${ref.ref}`);
  }
  if (!response.ok) {
    throw new GithubRepositoryImportError(502, `GitHub returned HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_TARBALL_BYTES) {
    throw new GithubRepositoryImportError(
      400,
      `tarball too large (${Math.round(buffer.byteLength / 1024 / 1024)} MB)`,
    );
  }
  return buffer;
}

function validateArchivePath(archivePath: string): string[] {
  if (!archivePath || archivePath.startsWith("/") || archivePath.includes("\\") || /^[A-Za-z]:/.test(archivePath)) {
    throw new GithubRepositoryImportError(400, `unsafe path in GitHub archive: ${archivePath}`);
  }
  const normalized = archivePath.replace(/\/+$/, "");
  const parts = normalized.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new GithubRepositoryImportError(400, `unsafe path in GitHub archive: ${archivePath}`);
  }
  return parts;
}

async function validateArchive(tarPath: string): Promise<void> {
  let entryCount = 0;
  let totalBytes = 0;
  const roots = new Set<string>();
  let validationError: GithubRepositoryImportError | undefined;
  try {
    await tar.list({
      file: tarPath,
      strict: true,
      onReadEntry(entry) {
        try {
          const parts = validateArchivePath(entry.path);
          roots.add(parts[0] ?? "");
          if (++entryCount > MAX_ARCHIVE_ENTRIES) {
            throw new GithubRepositoryImportError(400, "GitHub archive contains too many entries");
          }
          if (entry.type !== "File" && entry.type !== "Directory") {
            throw new GithubRepositoryImportError(400, `unsupported entry type in GitHub archive: ${entry.type}`);
          }
          if (entry.type === "File") {
            totalBytes += entry.size;
            if (totalBytes > MAX_EXTRACTED_BYTES) {
              throw new GithubRepositoryImportError(400, "GitHub archive expands beyond the allowed size");
            }
          }
        } catch (error) {
          validationError =
            error instanceof GithubRepositoryImportError
              ? error
              : new GithubRepositoryImportError(400, "invalid entry in GitHub archive");
        }
      },
      onwarn(_code, message) {
        validationError ??= new GithubRepositoryImportError(400, `invalid GitHub archive: ${message}`);
      },
    });
  } catch (error) {
    if (error instanceof GithubRepositoryImportError) {
      throw error;
    }
    throw new GithubRepositoryImportError(
      400,
      `invalid GitHub archive: ${error instanceof Error ? error.message : error}`,
    );
  }
  if (validationError) {
    throw validationError;
  }
  if (entryCount === 0 || roots.size !== 1 || roots.has("")) {
    throw new GithubRepositoryImportError(400, "unexpected tarball layout from GitHub");
  }
}

export async function extractGithubRepositoryArchive(
  buffer: Buffer,
  ref: GithubRepositoryRef,
): Promise<ExtractedGithubRepository> {
  assertSafeRef(ref);
  if (buffer.byteLength > MAX_TARBALL_BYTES) {
    throw new GithubRepositoryImportError(
      400,
      `tarball too large (${Math.round(buffer.byteLength / 1024 / 1024)} MB)`,
    );
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hb-github-import-"));
  try {
    const tarPath = path.join(tmpRoot, "archive.tgz");
    const outDir = path.join(tmpRoot, "x");
    fs.writeFileSync(tarPath, buffer);
    await validateArchive(tarPath);
    fs.mkdirSync(outDir);
    await tar.x({ file: tarPath, cwd: outDir, strict: true });

    const roots = fs.readdirSync(outDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    if (roots.length !== 1) {
      throw new GithubRepositoryImportError(400, "unexpected tarball layout from GitHub");
    }
    const repoRoot = path.join(outDir, roots[0].name);
    const contentRoot = path.resolve(repoRoot, ...ref.subPath.split("/").filter(Boolean));
    if (contentRoot !== repoRoot && !contentRoot.startsWith(`${repoRoot}${path.sep}`)) {
      throw new GithubRepositoryImportError(400, "resolved content path escapes the repository");
    }
    if (!fs.existsSync(contentRoot) || !fs.statSync(contentRoot).isDirectory()) {
      throw new GithubRepositoryImportError(404, `GitHub content path not found: ${ref.subPath || "."}`);
    }

    let cleaned = false;
    return {
      repoRoot,
      contentRoot,
      cleanup() {
        if (!cleaned) {
          cleaned = true;
          fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    if (error instanceof GithubRepositoryImportError) {
      throw error;
    }
    throw new GithubRepositoryImportError(
      400,
      `invalid GitHub archive: ${error instanceof Error ? error.message : error}`,
    );
  }
}

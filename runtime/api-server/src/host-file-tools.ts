import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * File tools that operate on the HOST running the MiraOS runtime (the local
 * desktop machine), independent of a remote SSH workspace. They are the native
 * replacement for reading local files through browser file:// tabs.
 */

export class HostFileToolError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "HostFileToolError";
    this.statusCode = statusCode;
  }
}

const MAX_READ_FILE_BYTES = 8 * 1024 * 1024;
const MAX_READ_OUTPUT_BYTES = 24 * 1024;
const DEFAULT_READ_LIMIT = 400;
const MAX_READ_LIMIT = 2000;
const DEFAULT_LIST_ENTRIES = 200;
const MAX_LIST_ENTRIES = 1000;
const DEFAULT_SEARCH_RESULTS = 50;
const MAX_SEARCH_RESULTS = 200;
const MAX_SEARCH_FILES = 5000;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const MAX_WRITE_BYTES = 10 * 1024 * 1024;
const SEARCH_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".turbo",
  "vendor",
  "coverage",
  ".cache",
]);
// Windows directories are case-insensitive; compare lowercased names too.

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed =
    typeof value === "number" && Number.isFinite(value)
      ? Math.trunc(value)
      : typeof value === "string" && value.trim()
        ? Number.parseInt(value, 10)
        : NaN;
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

export function isWindowsHostAbsolutePath(value: string): boolean {
  const trimmed = value.trim();
  return (
    /^[A-Za-z]:[\\/]/.test(trimmed) ||
    /^\\\\[^\\]+\\[^\\]+/.test(trimmed)
  );
}

function normalizeHostPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new HostFileToolError(400, "path is required");
  }
  let expanded = trimmed;
  if (expanded === "~") {
    expanded = os.homedir();
  } else if (expanded.startsWith("~/") || expanded.startsWith("~\\")) {
    expanded = path.join(os.homedir(), expanded.slice(2));
  }
  // On Windows `path.isAbsolute("/home2/x")` is true, but it resolves to
  // C:\home2\x. That is a remote VPS path — reject it here instead of creating
  // a fake local tree. Host tools only accept real Windows paths (drive/UNC).
  if (process.platform === "win32" && !isWindowsHostAbsolutePath(expanded)) {
    throw new HostFileToolError(
      400,
      `"${rawPath}" looks like a POSIX/remote path, not a local Windows path. host_* tools only touch this Windows machine; pass a drive path like D:\\project\\file.ts. Remote VPS files are accessed through the SSH workspace tools, not host_* tools.`,
    );
  }
  if (!path.isAbsolute(expanded)) {
    throw new HostFileToolError(
      400,
      `"${rawPath}" is not an absolute local path. Pass the full path on the desktop host (for example D:\\project\\file.ts).`,
    );
  }
  return path.normalize(expanded);
}

function mapFsError(error: unknown, action: string): HostFileToolError {
  if (error instanceof HostFileToolError) {
    return error;
  }
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOENT") {
    return new HostFileToolError(404, `${action}: path not found`);
  }
  if (code === "EACCES" || code === "EPERM") {
    return new HostFileToolError(403, `${action}: permission denied`);
  }
  if (code === "EISDIR") {
    return new HostFileToolError(400, `${action}: path is a directory`);
  }
  if (code === "ENOTDIR") {
    return new HostFileToolError(400, `${action}: a parent path component is not a directory`);
  }
  return new HostFileToolError(
    500,
    `${action}: ${error instanceof Error ? error.message : String(error)}`,
  );
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, "utf8") <= maxBytes) {
    return value;
  }
  let result = "";
  let bytes = 0;
  for (const char of value) {
    const charBytes = Buffer.byteLength(char, "utf8");
    if (bytes + charBytes > maxBytes) {
      break;
    }
    result += char;
    bytes += charBytes;
  }
  return result;
}

export interface HostReadFileParams {
  path: string;
  offset?: unknown;
  limit?: unknown;
}

export async function readHostFile(params: HostReadFileParams): Promise<Record<string, unknown>> {
  const resolved = normalizeHostPath(params.path);
  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      throw new HostFileToolError(
        400,
        "path is a directory — use host_list_dir to list it or pass a file path",
      );
    }
    if (!stat.isFile()) {
      throw new HostFileToolError(400, "path is not a regular file");
    }
    if (stat.size > MAX_READ_FILE_BYTES) {
      throw new HostFileToolError(
        413,
        `file is too large (${Math.round(stat.size / 1024 / 1024)} MB); host_read_file reads files up to ${Math.round(MAX_READ_FILE_BYTES / 1024 / 1024)} MB`,
      );
    }
    const buffer = await fs.readFile(resolved);
    if (buffer.includes(0)) {
      throw new HostFileToolError(
        415,
        "file appears to be binary — host_read_file only reads UTF-8 text files",
      );
    }
    const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
    const lines = text.split(/\r?\n/);
    const totalLines = lines.length;
    const offset = clampInteger(params.offset, 1, 1, Math.max(1, totalLines + 1));
    const limit = clampInteger(params.limit, DEFAULT_READ_LIMIT, 1, MAX_READ_LIMIT);
    const startIndex = Math.min(offset - 1, totalLines);
    const selected = lines.slice(startIndex, startIndex + limit);
    let content = selected.join("\n");
    let truncatedByBytes = false;
    let endLine = startIndex + selected.length;

    if (Buffer.byteLength(content, "utf8") > MAX_READ_OUTPUT_BYTES) {
      content = truncateUtf8(content, MAX_READ_OUTPUT_BYTES);
      truncatedByBytes = true;
      endLine = startIndex + (content.length === 0 ? 0 : content.split("\n").length);
    }

    const hasMoreLines = endLine < totalLines;
    return {
      path: resolved,
      host: os.hostname(),
      platform: process.platform,
      size_bytes: stat.size,
      modified_at: stat.mtime.toISOString(),
      total_lines: totalLines,
      start_line: startIndex + 1,
      end_line: endLine,
      truncated: truncatedByBytes || hasMoreLines,
      truncated_by_bytes: truncatedByBytes,
      has_more: hasMoreLines,
      next_offset: hasMoreLines ? endLine + 1 : null,
      content,
    };
  } catch (error) {
    throw mapFsError(error, "host_read_file");
  }
}

export interface HostListDirParams {
  path: string;
  max_entries?: unknown;
}

function entryType(entry: import("node:fs").Dirent): string {
  if (entry.isSymbolicLink()) return "symlink";
  if (entry.isDirectory()) return "directory";
  if (entry.isFile()) return "file";
  return "other";
}

export async function listHostDirectory(
  params: HostListDirParams,
): Promise<Record<string, unknown>> {
  const resolved = normalizeHostPath(params.path);
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
      throw new HostFileToolError(400, "path is not a directory — use host_read_file for files");
    }
    const rawEntries = await fs.readdir(resolved, { withFileTypes: true });
    rawEntries.sort((left, right) => {
      const leftDir = left.isDirectory() ? 0 : 1;
      const rightDir = right.isDirectory() ? 0 : 1;
      return leftDir - rightDir || left.name.localeCompare(right.name);
    });
    const maxEntries = clampInteger(
      params.max_entries,
      DEFAULT_LIST_ENTRIES,
      1,
      MAX_LIST_ENTRIES,
    );
    const selected = rawEntries.slice(0, maxEntries);
    const entries = await Promise.all(
      selected.map(async (entry) => {
        const fullPath = path.join(resolved, entry.name);
        let sizeBytes: number | null = null;
        let modifiedAt: string | null = null;
        try {
          const entryStat = await fs.lstat(fullPath);
          sizeBytes = entryStat.isFile() ? entryStat.size : null;
          modifiedAt = entryStat.mtime.toISOString();
        } catch {
          // Entry vanished between readdir and stat; still list its name/type.
        }
        return {
          name: entry.name,
          path: fullPath,
          type: entryType(entry),
          size_bytes: sizeBytes,
          modified_at: modifiedAt,
        };
      }),
    );
    return {
      path: resolved,
      host: os.hostname(),
      platform: process.platform,
      total_entries: rawEntries.length,
      returned_entries: entries.length,
      truncated: rawEntries.length > entries.length,
      entries,
    };
  } catch (error) {
    throw mapFsError(error, "host_list_dir");
  }
}

export interface HostSearchFilesParams {
  path: string;
  pattern: string;
  case_sensitive?: unknown;
  max_results?: unknown;
}

export async function searchHostFiles(
  params: HostSearchFilesParams,
): Promise<Record<string, unknown>> {
  const resolved = normalizeHostPath(params.path);
  const pattern = String(params.pattern ?? "");
  if (!pattern) {
    throw new HostFileToolError(400, "pattern is required");
  }
  if (pattern.length > 2000) {
    throw new HostFileToolError(400, "pattern is too long (max 2000 characters)");
  }
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, params.case_sensitive === true ? "" : "i");
  } catch (error) {
    throw new HostFileToolError(
      400,
      `invalid regular expression: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const maxResults = clampInteger(
    params.max_results,
    DEFAULT_SEARCH_RESULTS,
    1,
    MAX_SEARCH_RESULTS,
  );

  try {
    const rootStat = await fs.stat(resolved);
    const matches: Array<Record<string, unknown>> = [];
    let filesScanned = 0;
    let truncated = false;

    const scanFile = async (filePath: string): Promise<void> => {
      if (matches.length >= maxResults || filesScanned >= MAX_SEARCH_FILES) {
        truncated = true;
        return;
      }
      let fileStat: Awaited<ReturnType<typeof fs.stat>>;
      try {
        fileStat = await fs.stat(filePath);
      } catch {
        return;
      }
      if (!fileStat.isFile() || fileStat.size > MAX_SEARCH_FILE_BYTES) {
        return;
      }
      filesScanned += 1;
      let content: string;
      try {
        const buffer = await fs.readFile(filePath);
        if (buffer.includes(0)) {
          return;
        }
        content = buffer.toString("utf8");
      } catch {
        return;
      }
      const lines = content.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? "";
        const match = regex.exec(line);
        if (!match) {
          continue;
        }
        matches.push({
          path: filePath,
          line: index + 1,
          column: match.index + 1,
          text: line.trim().slice(0, 300),
        });
        if (matches.length >= maxResults) {
          truncated = true;
          return;
        }
      }
    };

    if (rootStat.isFile()) {
      await scanFile(resolved);
    } else if (rootStat.isDirectory()) {
      const pendingDirs: string[] = [resolved];
      while (pendingDirs.length > 0 && matches.length < maxResults && filesScanned < MAX_SEARCH_FILES) {
        const currentDir = pendingDirs.pop();
        if (!currentDir) {
          break;
        }
        let entries: import("node:fs").Dirent[];
        try {
          entries = await fs.readdir(currentDir, { withFileTypes: true });
        } catch {
          continue;
        }
        entries.sort((left, right) => left.name.localeCompare(right.name));
        for (const entry of entries) {
          if (matches.length >= maxResults || filesScanned >= MAX_SEARCH_FILES) {
            truncated = true;
            break;
          }
          const entryPath = path.join(currentDir, entry.name);
          if (entry.isSymbolicLink()) {
            continue;
          }
          if (entry.isDirectory()) {
            if (!SEARCH_SKIP_DIRS.has(entry.name.toLowerCase())) {
              pendingDirs.push(entryPath);
            }
            continue;
          }
          if (entry.isFile()) {
            await scanFile(entryPath);
          }
        }
      }
    } else {
      throw new HostFileToolError(400, "path is neither a file nor a directory");
    }

    return {
      path: resolved,
      host: os.hostname(),
      platform: process.platform,
      pattern,
      case_sensitive: params.case_sensitive === true,
      files_scanned: filesScanned,
      match_count: matches.length,
      truncated,
      matches,
    };
  } catch (error) {
    throw mapFsError(error, "host_search_files");
  }
}

export interface HostWriteFileParams {
  path: string;
  content: string;
  create_directories?: unknown;
}

export async function writeHostFile(params: HostWriteFileParams): Promise<Record<string, unknown>> {
  const resolved = normalizeHostPath(params.path);
  if (typeof params.content !== "string") {
    throw new HostFileToolError(400, "content must be a string");
  }
  const byteLength = Buffer.byteLength(params.content, "utf8");
  if (byteLength > MAX_WRITE_BYTES) {
    throw new HostFileToolError(
      413,
      `content is too large (${Math.round(byteLength / 1024 / 1024)} MB); host_write_file writes up to ${Math.round(MAX_WRITE_BYTES / 1024 / 1024)} MB`,
    );
  }
  try {
    const parentDir = path.dirname(resolved);
    if (params.create_directories === true) {
      await fs.mkdir(parentDir, { recursive: true });
    } else {
      const parentStat = await fs.stat(parentDir).catch(() => null);
      if (!parentStat || !parentStat.isDirectory()) {
        throw new HostFileToolError(
          404,
          "parent directory does not exist — set create_directories=true to create it",
        );
      }
    }
    const existing = await fs.stat(resolved).catch(() => null);
    if (existing?.isDirectory()) {
      throw new HostFileToolError(400, "path is a directory");
    }
    await fs.writeFile(resolved, params.content, "utf8");
    const writtenStat = await fs.stat(resolved);
    return {
      path: resolved,
      host: os.hostname(),
      platform: process.platform,
      bytes_written: byteLength,
      created: existing === null,
      modified_at: writtenStat.mtime.toISOString(),
    };
  } catch (error) {
    throw mapFsError(error, "host_write_file");
  }
}

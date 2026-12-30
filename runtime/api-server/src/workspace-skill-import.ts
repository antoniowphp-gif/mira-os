import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import yaml from "js-yaml";
import JSZip from "jszip";

import {
  canonicalGithubSourceId,
  downloadGithubRepositoryArchive,
  extractGithubRepositoryArchive,
  GithubRepositoryImportError,
  parseGithubRepositoryRef,
  type GithubRepositoryRef,
} from "./workspace-github-import.js";

/**
 * Import an open-source skill (a folder containing SKILL.md, optionally with
 * bundled scripts/ and references/) straight from a public GitHub repo into a
 * workspace's skills/ dir, where the runtime auto-discovers it. This is the
 * folder-aware sibling of `materializeSkill`, which only lands a single body.
 *
 * Foreign SKILL.md files (Anthropic / Claude Code format) are accepted as-is;
 * `allowed-tools` is mapped to `miraos_granted_tools` and the frontmatter
 * `name` is aligned to the installed skill id. Unknown fields are preserved.
 */

const MAX_SKILL_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const MAX_FILES = 10000;
const GITHUB_SOURCE_FILE = ".miraos-source.json";
// Uploads are base64-encoded through the remote API. The 3 GB JSON body
// limit allows a 2 GB archive plus its encoded representation and envelope.
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;

export class SkillImportError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "SkillImportError";
    this.statusCode = statusCode;
  }
}

export type GithubSkillRef = GithubRepositoryRef;

export interface SkillImportFile {
  path: string;
  size: number;
  executable: boolean;
}

export interface SkillImportPreview {
  id: string;
  name: string;
  description: string;
  granted_tools: string[];
  files: SkillImportFile[];
  body_preview: string;
  source_url: string;
  ref: string;
}

export interface SkillImportCandidatePreview extends SkillImportPreview {
  skillPath: string;
}

export interface SkillImportResult {
  id: string;
  name: string;
  description: string;
  content?: string;
  granted_tools: string[];
  files: SkillImportFile[];
  source_url: string;
  ref: string;
  replaced: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function slugifySkillId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .replace(/-+/g, "-");
  if (!slug || slug === "." || slug === "..") {
    throw new SkillImportError(422, `cannot derive a valid skill id from name "${name}"`);
  }
  return slug;
}

/**
 * Parse a github.com URL into repo coordinates + the sub-path of the skill
 * folder. Accepts a bare repo, a `tree/<ref>/<path>` folder, or a
 * `blob/<ref>/<path>/SKILL.md` file (the file's folder is used). The ref is a
 * single URL segment; pass `refOverride` for branches whose name has a slash.
 */
export function parseGithubSkillRef(rawUrl: string, refOverride?: string): GithubSkillRef {
  return mapGithubImportError(() => parseGithubRepositoryRef(rawUrl, refOverride));
}

interface MappedSkill {
  content: string;
  name: string;
  description: string;
  grantedTools: string[];
}

interface ParsedSkill {
  frontmatter: Record<string, unknown>;
  body: string;
  name: string;
  description: string;
}

function parseSkillMarkdown(raw: string): ParsedSkill {
  if (!raw.startsWith("---")) {
    throw new SkillImportError(422, "SKILL.md must start with YAML frontmatter (--- ... ---)");
  }
  const end = raw.indexOf("\n---", 3);
  if (end === -1) {
    throw new SkillImportError(422, "SKILL.md frontmatter is not terminated by a closing ---");
  }
  let parsed: unknown;
  try {
    parsed = yaml.load(raw.slice(3, end));
  } catch (error) {
    throw new SkillImportError(422, `invalid SKILL.md frontmatter: ${error instanceof Error ? error.message : error}`);
  }
  const frontmatter = isRecord(parsed) ? parsed : {};
  return {
    frontmatter,
    body: raw.slice(end + 4).replace(/^\r?\n/, ""),
    name: typeof frontmatter.name === "string" ? frontmatter.name.trim() : "",
    description: typeof frontmatter.description === "string" ? frontmatter.description.trim() : "",
  };
}

/**
 * Normalize a foreign SKILL.md so the runtime loader accepts it: the
 * frontmatter `name` is forced to the installed `id`, and `allowed-tools` is
 * folded into `miraos_granted_tools`. When nothing needs changing the raw
 * body is kept verbatim to preserve fidelity.
 */
export function mapSkillFrontmatter(raw: string, id: string): MappedSkill {
  const { frontmatter, body, name, description } = parseSkillMarkdown(raw);
  if (!description) {
    throw new SkillImportError(422, "SKILL.md frontmatter must include a non-empty 'description'");
  }
  const grantedTools = toStringArray(frontmatter.miraos_granted_tools ?? frontmatter["allowed-tools"]);

  const needsRewrite = name !== id || "allowed-tools" in frontmatter;
  if (!needsRewrite) {
    return { content: raw, name, description, grantedTools };
  }

  const next: Record<string, unknown> = { ...frontmatter, name: id };
  if ("allowed-tools" in next) {
    if (next.miraos_granted_tools === undefined && grantedTools.length > 0) {
      next.miraos_granted_tools = grantedTools;
    }
    delete next["allowed-tools"];
  }
  const nextFrontmatter = yaml.dump(next, { lineWidth: -1 }).trimEnd();
  const content = `---\n${nextFrontmatter}\n---\n${body}`;
  return { content, name: id, description, grantedTools };
}

function bodyPreview(content: string): string {
  const end = content.startsWith("---") ? content.indexOf("\n---", 3) : -1;
  const body = end === -1 ? content : content.slice(end + 4);
  return body.replace(/^\r?\n/, "").slice(0, 1500);
}

function mapGithubImportError<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    if (error instanceof GithubRepositoryImportError) {
      throw new SkillImportError(error.statusCode, error.message);
    }
    throw error;
  }
}

async function mapGithubImportErrorAsync<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof GithubRepositoryImportError) {
      throw new SkillImportError(error.statusCode, error.message);
    }
    throw error;
  }
}

interface ExtractedSkill {
  skillSrc: string;
  cleanup: () => void;
}

interface ExtractedGithubSkill extends ExtractedSkill {
  skillPath: string;
  repoSkillCount: number;
}

// Find folders that directly contain a SKILL.md, looking at the repo root's
// immediate children and one level into a `skills/` dir (the common plugin /
// collection layout: `.claude-plugin` repos keep skills in `skills/<name>/`).
// Used to salvage a bare-repo URL whose root has no SKILL.md.
function findSkillDirs(repoRoot: string): string[] {
  const found: string[] = [];
  const bases = [repoRoot, path.join(repoRoot, "skills")];
  for (const base of bases) {
    if (!(fs.existsSync(base) && fs.statSync(base).isDirectory())) {
      continue;
    }
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) {
        continue;
      }
      const dir = path.join(base, entry.name);
      if (fs.existsSync(path.join(dir, "SKILL.md"))) {
        found.push(dir);
      }
    }
  }
  return found;
}

function findAllSkillDirs(repoRoot: string): string[] {
  if (fs.existsSync(path.join(repoRoot, "SKILL.md"))) {
    return [repoRoot];
  }
  return findSkillDirs(repoRoot);
}

function findSkillDirsForRef(repoRoot: string, contentRoot: string, subPath: string): string[] {
  if (fs.existsSync(path.join(contentRoot, "SKILL.md"))) {
    return [contentRoot];
  }
  return subPath ? [] : findAllSkillDirs(repoRoot);
}

function resolveSelectedSkillPath(repoRoot: string, candidates: string[], skillPath?: string): string {
  if (skillPath === undefined) {
    if (candidates.length === 1 && candidates[0]) {
      return candidates[0];
    }
    if (candidates.length > 1) {
      const rels = candidates.map((candidate) => path.relative(repoRoot, candidate).split(path.sep).join("/")).join(", ");
      throw new SkillImportError(
        422,
        `repo has ${candidates.length} skills (${rels}); point the URL at one skill folder`,
      );
    }
    throw new SkillImportError(404, "no SKILL.md found; point the URL at the skill folder");
  }

  if (skillPath && !skillPath.split("/").every((part) => part && part !== "." && part !== "..") ||
    skillPath.startsWith("/") || skillPath.includes("\\")) {
    throw new SkillImportError(400, "invalid selected skill path");
  }
  const resolved = path.resolve(repoRoot, ...skillPath.split("/").filter(Boolean));
  if (resolved !== repoRoot && !resolved.startsWith(`${repoRoot}${path.sep}`)) {
    throw new SkillImportError(400, "selected skill path escapes the repository");
  }
  const selected = candidates.find((candidate) => candidate === resolved);
  if (!selected) {
    throw new SkillImportError(404, `selected skill not found at "${skillPath}"`);
  }
  return selected;
}

async function extractSkillFolder(
  buffer: Buffer,
  ref: GithubSkillRef,
  skillPath?: string,
): Promise<ExtractedGithubSkill> {
  const extracted = await mapGithubImportErrorAsync(() => extractGithubRepositoryArchive(buffer, ref));
  try {
    const candidates = findSkillDirsForRef(extracted.repoRoot, extracted.contentRoot, ref.subPath);
    if (candidates.length === 0 && ref.subPath) {
      throw new SkillImportError(
        404,
        `no SKILL.md found at "${ref.subPath}"; point the URL at the skill folder`,
      );
    }
    const selected = resolveSelectedSkillPath(extracted.repoRoot, candidates, skillPath);
    return {
      skillSrc: selected,
      skillPath: path.relative(extracted.repoRoot, selected).split(path.sep).join("/"),
      repoSkillCount: findAllSkillDirs(extracted.repoRoot).length,
      cleanup: extracted.cleanup,
    };
  } catch (error) {
    extracted.cleanup();
    throw error;
  }
}

function collectFiles(root: string): SkillImportFile[] {
  const files: SkillImportFile[] = [];
  let totalBytes = 0;
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const stats = fs.lstatSync(abs);
      if (stats.isSymbolicLink()) {
        continue;
      }
      if (stats.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!stats.isFile()) {
        continue;
      }
      if (files.length >= MAX_FILES) {
        throw new SkillImportError(400, `skill has too many files (>${MAX_FILES})`);
      }
      totalBytes += stats.size;
      if (totalBytes > MAX_SKILL_BYTES) {
        throw new SkillImportError(400, `skill is too large (>${Math.round(MAX_SKILL_BYTES / 1024 / 1024)} MB)`);
      }
      files.push({
        path: path.relative(root, abs).split(path.sep).join("/"),
        size: stats.size,
        executable: (stats.mode & 0o111) !== 0,
      });
    }
  };
  walk(root);
  return files;
}

function readSkill(
  skillSrc: string,
  idOverride?: string,
): { id: string; mapped: MappedSkill; files: SkillImportFile[] } {
  const raw = fs.readFileSync(path.join(skillSrc, "SKILL.md"), "utf8");
  const head = parseSkillMarkdown(raw);
  const id = idOverride ?? slugifySkillId(head.name || head.description.slice(0, 40));
  const mapped = mapSkillFrontmatter(raw, id);
  return { id, mapped, files: collectFiles(skillSrc) };
}

function readGithubSourceId(skillDir: string): string | null {
  const sourceFile = path.join(skillDir, GITHUB_SOURCE_FILE);
  let raw: string;
  try {
    const stats = fs.lstatSync(sourceFile);
    if (!stats.isFile()) {
      return null;
    }
    raw = fs.readFileSync(sourceFile, "utf8");
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return null;
    }
    throw error;
  }
  try {
    const data: unknown = JSON.parse(raw);
    return isRecord(data) && typeof data.sourceId === "string" ? data.sourceId : null;
  } catch {
    return null;
  }
}

function findGithubSourceDir(skillsRoot: string, sourceId: string): string | null {
  for (const entry of fs.readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const candidate = path.join(skillsRoot, entry.name);
    if (readGithubSourceId(candidate) === sourceId) {
      return candidate;
    }
  }
  return null;
}

function disambiguateGithubSkillId(skillsRoot: string, baseId: string, sourceId: string): string {
  const digest = createHash("sha256").update(sourceId).digest("hex");
  for (let length = 8; length <= digest.length; length += 4) {
    const candidateId = `${baseId}-${digest.slice(0, length)}`;
    const candidateDir = path.join(skillsRoot, candidateId);
    if (!fs.existsSync(candidateDir) || readGithubSourceId(candidateDir) === sourceId) {
      return candidateId;
    }
  }
  throw new SkillImportError(409, "could not find a unique skill directory for this GitHub source");
}

function repoSkillId(repo: string): string {
  const normalized = slugifySkillId(repo.replace(/^claude-skill-/i, ""));
  return normalized.endsWith("-skills") ? normalized : `${normalized}-skills`;
}

export async function previewSkillFromGithub(params: { url: string; ref?: string }): Promise<SkillImportPreview> {
  const candidates = await previewSkillsFromGithub(params);
  if (candidates.length !== 1) {
    const paths = candidates.map((candidate) => candidate.skillPath || "repository root").join(", ");
    throw new SkillImportError(
      422,
      `repo has ${candidates.length} skills (${paths}); point the URL at one skill folder`,
    );
  }
  const { skillPath: _skillPath, ...preview } = candidates[0]!;
  return preview;
}

export async function previewSkillsFromGithub(params: {
  url: string;
  ref?: string;
}): Promise<SkillImportCandidatePreview[]> {
  const ref = parseGithubSkillRef(params.url, params.ref);
  const buffer = await mapGithubImportErrorAsync(() => downloadGithubRepositoryArchive(ref));
  const extracted = await mapGithubImportErrorAsync(() => extractGithubRepositoryArchive(buffer, ref));
  try {
    const skillDirs = findSkillDirsForRef(extracted.repoRoot, extracted.contentRoot, ref.subPath);
    if (skillDirs.length === 0) {
      const where = ref.subPath ? ` at "${ref.subPath}"` : "";
      throw new SkillImportError(404, `no SKILL.md found${where}; point the URL at the skill folder`);
    }

    return skillDirs.map((skillSrc) => {
      const { id, mapped, files } = readSkill(skillSrc);
      return {
        skillPath: path.relative(extracted.repoRoot, skillSrc).split(path.sep).join("/"),
        id,
        name: mapped.name,
        description: mapped.description,
        granted_tools: mapped.grantedTools,
        files,
        body_preview: bodyPreview(mapped.content),
        source_url: params.url.trim(),
        ref: ref.ref,
      };
    });
  } finally {
    extracted.cleanup();
  }
}

/**
 * Land a prepared skill folder (anything with a SKILL.md at its root) into the
 * workspace. The half of an import that has nothing to do with where the folder
 * came from — a GitHub tarball and an uploaded archive both end up here, so both
 * get the frontmatter mapping, the traversal guards and the executable bits.
 */
function installSkillFolder(params: {
  workspaceDir: string;
  skillSrc: string;
  sourceUrl: string;
  ref: string;
  includeContent?: boolean;
  skillId?: string;
  sourceId?: string;
}): SkillImportResult {
  const skillsRoot = path.resolve(params.workspaceDir, "skills");
  fs.mkdirSync(skillsRoot, { recursive: true });
  let { id } = readSkill(params.skillSrc, params.skillId);
  let skillDir = path.resolve(skillsRoot, id);
  let replaced = false;

  if (params.sourceId) {
    const existing = findGithubSourceDir(skillsRoot, params.sourceId);
    if (existing) {
      skillDir = existing;
      id = path.basename(existing);
      replaced = true;
    } else if (fs.existsSync(skillDir)) {
      id = disambiguateGithubSkillId(skillsRoot, id, params.sourceId);
      skillDir = path.join(skillsRoot, id);
    }
  } else {
    replaced = fs.existsSync(skillDir);
  }

  if (skillDir !== path.join(skillsRoot, id)) {
    throw new SkillImportError(400, "resolved skill id is not a safe directory name");
  }
  const { mapped, files } = readSkill(params.skillSrc, id);
  if (params.sourceId && files.some((file) => file.path === GITHUB_SOURCE_FILE)) {
    throw new SkillImportError(400, `${GITHUB_SOURCE_FILE} is reserved for GitHub source ownership`);
  }

  const stageRoot = fs.mkdtempSync(path.join(params.workspaceDir, ".miraos-skill-stage-"));
  const stagedSkillDir = path.join(stageRoot, id);
  const backupDir = path.join(params.workspaceDir, `.miraos-skill-backup-${randomUUID()}`);
  let movedOldInstall = false;
  try {
    fs.mkdirSync(stagedSkillDir, { recursive: true });
    for (const file of files) {
      const dest = path.resolve(stagedSkillDir, file.path);
      if (dest !== stagedSkillDir && !dest.startsWith(`${stagedSkillDir}${path.sep}`)) {
        throw new SkillImportError(400, `path traversal not allowed: ${file.path}`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (file.path === "SKILL.md") {
        fs.writeFileSync(dest, mapped.content, "utf8");
      } else {
        fs.copyFileSync(path.join(params.skillSrc, file.path), dest);
      }
      if (file.executable) {
        fs.chmodSync(dest, fs.statSync(dest).mode | 0o111);
      }
    }

    if (params.sourceId) {
      fs.writeFileSync(
        path.join(stagedSkillDir, GITHUB_SOURCE_FILE),
        JSON.stringify({ sourceId: params.sourceId }, null, 2),
        "utf8",
      );
    }

    if (fs.existsSync(skillDir)) {
      fs.renameSync(skillDir, backupDir);
      movedOldInstall = true;
    }
    try {
      fs.renameSync(stagedSkillDir, skillDir);
    } catch (error) {
      if (movedOldInstall) {
        try {
          fs.renameSync(backupDir, skillDir);
          movedOldInstall = false;
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            "skill installation failed and the previous install could not be restored",
          );
        }
      }
      throw error;
    }
    if (movedOldInstall) {
      fs.rmSync(backupDir, { recursive: true, force: true });
      movedOldInstall = false;
    }
  } catch (error) {
    if (movedOldInstall) {
      try {
        if (fs.existsSync(skillDir)) {
          fs.rmSync(skillDir, { recursive: true, force: true });
        }
        fs.renameSync(backupDir, skillDir);
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "skill installation failed and the previous install could not be restored",
        );
      }
    }
    throw error;
  } finally {
    fs.rmSync(stageRoot, { recursive: true, force: true });
  }

  return {
    id,
    name: mapped.name,
    description: mapped.description,
    ...(params.includeContent ? { content: mapped.content } : {}),
    granted_tools: mapped.grantedTools,
    files,
    source_url: params.sourceUrl,
    ref: params.ref,
    replaced,
  };
}

const UPLOAD_ARCHIVE_EXTENSIONS = /\.(zip|skill)$/i;
const UPLOAD_MARKDOWN_EXTENSIONS = /\.(md|markdown)$/i;

/**
 * Unpack an uploaded skill into a temp folder shaped the way `readSkill` expects
 * (a directory with SKILL.md at its root).
 *
 * A bare SKILL.md is the minimum a skill can be, so it is accepted on its own.
 * An archive follows the convention the ecosystem settled on: either SKILL.md
 * sits at the root, or there is exactly one top-level folder holding it.
 */
async function unpackUploadedSkill(
  fileName: string,
  data: Buffer,
): Promise<ExtractedSkill> {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hb-skill-upload-"));
  const cleanup = (): void => fs.rmSync(tmpRoot, { recursive: true, force: true });
  try {
    const skillSrc = path.join(tmpRoot, "skill");
    fs.mkdirSync(skillSrc);

    if (UPLOAD_MARKDOWN_EXTENSIONS.test(fileName)) {
      fs.writeFileSync(path.join(skillSrc, "SKILL.md"), data);
      return { skillSrc, cleanup };
    }
    if (!UPLOAD_ARCHIVE_EXTENSIONS.test(fileName)) {
      throw new SkillImportError(400, "upload a .md, .zip or .skill file");
    }

    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(data);
    } catch {
      throw new SkillImportError(400, "that archive could not be opened as a zip");
    }

    // Write every entry first, then decide which directory is the skill root —
    // a zip made by "compress this folder" nests everything one level down.
    let written = 0;
    let totalBytes = 0;
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) {
        continue;
      }
      // Zip entry names are attacker-controlled: keep them inside the temp dir.
      const dest = path.resolve(skillSrc, entry.name);
      if (!dest.startsWith(`${skillSrc}${path.sep}`)) {
        throw new SkillImportError(400, `path traversal not allowed: ${entry.name}`);
      }
      if (++written > MAX_FILES) {
        throw new SkillImportError(400, `skill has too many files (>${MAX_FILES})`);
      }
      const content = await entry.async("nodebuffer");
      totalBytes += content.byteLength;
      if (totalBytes > MAX_SKILL_BYTES) {
        throw new SkillImportError(
          400,
          `skill is too large (>${Math.round(MAX_SKILL_BYTES / 1024 / 1024)} MB)`,
        );
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content);
      // JSZip carries the unix mode in the high 16 bits when the zip was made on
      // a unix host; a Windows-made zip has none, and scripts land non-executable.
      const mode = (entry.unixPermissions as number | null) ?? 0;
      if (typeof mode === "number" && (mode & 0o111) !== 0) {
        fs.chmodSync(dest, fs.statSync(dest).mode | 0o111);
      }
    }

    if (fs.existsSync(path.join(skillSrc, "SKILL.md"))) {
      return { skillSrc, cleanup };
    }
    const roots = fs
      .readdirSync(skillSrc, { withFileTypes: true })
      .filter((entry) => entry.isDirectory());
    if (roots.length === 1) {
      const nested = path.join(skillSrc, roots[0].name);
      if (fs.existsSync(path.join(nested, "SKILL.md"))) {
        return { skillSrc: nested, cleanup };
      }
    }
    throw new SkillImportError(
      400,
      "no SKILL.md found — the archive needs one at its root or in a single top-level folder",
    );
  } catch (error) {
    cleanup();
    throw error;
  }
}

/** Install a skill the user uploaded from their machine. */
export async function importSkillFromUpload(params: {
  workspaceDir: string;
  fileName: string;
  data: Buffer;
}): Promise<SkillImportResult> {
  if (params.data.byteLength > MAX_UPLOAD_BYTES) {
    throw new SkillImportError(
      400,
      `upload too large (>${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB)`,
    );
  }
  const { skillSrc, cleanup } = await unpackUploadedSkill(params.fileName, params.data);
  try {
    return installSkillFolder({
      workspaceDir: params.workspaceDir,
      skillSrc,
      sourceUrl: "",
      ref: "upload",
    });
  } finally {
    cleanup();
  }
}

export async function importSkillFromGithub(params: {
  workspaceDir: string;
  url: string;
  ref?: string;
  skillPath?: string;
  includeContent?: boolean;
}): Promise<SkillImportResult[]> {
  const ref = parseGithubSkillRef(params.url, params.ref);
  const buffer = await mapGithubImportErrorAsync(() => downloadGithubRepositoryArchive(ref));
  const extracted = await mapGithubImportErrorAsync(() => extractGithubRepositoryArchive(buffer, ref));
  try {
    const repoRoot = extracted.repoRoot;
    let skillDirs: string[];
    if (params.skillPath) {
      // Specific skill path requested - find that one
      const resolved = path.resolve(repoRoot, ...params.skillPath.split("/").filter(Boolean));
      if (resolved !== repoRoot && !resolved.startsWith(`${repoRoot}${path.sep}`)) {
        throw new SkillImportError(400, "selected skill path escapes the repository");
      }
      if (!fs.existsSync(path.join(resolved, "SKILL.md"))) {
        throw new SkillImportError(404, `no SKILL.md found at "${params.skillPath}"`);
      }
      skillDirs = [resolved];
    } else {
      // No specific path - find ALL skill dirs in the repo
      skillDirs = findAllSkillDirs(repoRoot);
      if (skillDirs.length === 0) {
        throw new SkillImportError(404, "no SKILL.md found; point the URL at the skill folder");
      }
    }

    // Install each skill
    const results: SkillImportResult[] = [];
    for (const skillSrc of skillDirs) {
      const raw = fs.readFileSync(path.join(skillSrc, "SKILL.md"), "utf8");
      const skillName = parseSkillMarkdown(raw).name || path.basename(skillSrc);
      const skillPath = path.relative(repoRoot, skillSrc).split(path.sep).join("/");
      // An explicit skillPath means the user picked one candidate folder —
      // name the install after the skill itself, not the whole repo.
      const skillId =
        params.skillPath || skillDirs.length > 1
          ? slugifySkillId(skillName)
          : repoSkillId(ref.repo);
      const sourceId = mapGithubImportError(() => canonicalGithubSourceId(ref, skillPath));
      const result = installSkillFolder({
        workspaceDir: params.workspaceDir,
        skillSrc,
        sourceUrl: params.url.trim(),
        ref: ref.ref,
        includeContent: params.includeContent,
        skillId,
        sourceId,
      });
      results.push(result);
    }
    return results;
  } finally {
    extracted.cleanup();
  }
}

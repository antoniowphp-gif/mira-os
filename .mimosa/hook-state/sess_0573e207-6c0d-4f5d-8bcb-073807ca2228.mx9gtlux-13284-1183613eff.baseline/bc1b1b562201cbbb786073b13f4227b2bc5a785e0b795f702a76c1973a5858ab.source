import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

import * as tar from "tar";

import {
  importSkillFromGithub,
  mapSkillFrontmatter,
  parseGithubSkillRef,
  previewSkillsFromGithub,
  SkillImportError,
  slugifySkillId,
} from "./workspace-skill-import.js";

// ─── parseGithubSkillRef ──────────────────────────────────────────────

test("parseGithubSkillRef: tree URL yields owner/repo/ref/subPath", () => {
  const ref = parseGithubSkillRef("https://github.com/anthropics/skills/tree/main/document-skills/pdf");
  assert.deepEqual(ref, { owner: "anthropics", repo: "skills", ref: "main", subPath: "document-skills/pdf" });
});

test("parseGithubSkillRef: blob URL drops the SKILL.md filename to the folder", () => {
  const ref = parseGithubSkillRef("https://github.com/anthropics/skills/blob/main/document-skills/pdf/SKILL.md");
  assert.equal(ref.subPath, "document-skills/pdf");
});

test("parseGithubSkillRef: bare repo defaults ref to HEAD with empty subPath", () => {
  const ref = parseGithubSkillRef("https://github.com/acme/my-skill");
  assert.deepEqual(ref, { owner: "acme", repo: "my-skill", ref: "HEAD", subPath: "" });
});

test("parseGithubSkillRef: refOverride wins over the URL ref", () => {
  const ref = parseGithubSkillRef("https://github.com/acme/repo/tree/main/s", "release/2026.630");
  assert.equal(ref.ref, "release/2026.630");
});

test("parseGithubSkillRef: rejects non-github URLs", () => {
  assert.throws(() => parseGithubSkillRef("https://gitlab.com/a/b"), SkillImportError);
});

test("parseGithubSkillRef: rejects path traversal", () => {
  assert.throws(() => parseGithubSkillRef("https://github.com/a/b/tree/main/../../etc"), SkillImportError);
});

// ─── slugifySkillId ───────────────────────────────────────────────────

test("slugifySkillId: normalizes spaces and case", () => {
  assert.equal(slugifySkillId("PDF Form Filler"), "pdf-form-filler");
});

test("slugifySkillId: throws on names that reduce to nothing", () => {
  assert.throws(() => slugifySkillId("!!!"), SkillImportError);
});

// ─── mapSkillFrontmatter ──────────────────────────────────────────────

test("mapSkillFrontmatter: keeps body verbatim when name matches and no allowed-tools", () => {
  const raw = "---\nname: pdf\ndescription: Work with PDFs.\n---\n# PDF\n\nbody\n";
  const mapped = mapSkillFrontmatter(raw, "pdf");
  assert.equal(mapped.content, raw);
  assert.equal(mapped.name, "pdf");
  assert.equal(mapped.description, "Work with PDFs.");
});

test("mapSkillFrontmatter: maps allowed-tools to miraos_granted_tools", () => {
  const raw = "---\nname: pdf\ndescription: Work with PDFs.\nallowed-tools: bash, python\n---\n# PDF\nbody\n";
  const mapped = mapSkillFrontmatter(raw, "pdf");
  assert.deepEqual(mapped.grantedTools, ["bash", "python"]);
  assert.match(mapped.content, /miraos_granted_tools/);
  assert.doesNotMatch(mapped.content, /allowed-tools/);
});

test("mapSkillFrontmatter: forces frontmatter name to the installed id", () => {
  const raw = "---\nname: Some Skill\ndescription: Does things.\n---\nbody\n";
  const mapped = mapSkillFrontmatter(raw, "some-skill");
  assert.match(mapped.content, /name: some-skill/);
});

test("mapSkillFrontmatter: throws when description is missing", () => {
  const raw = "---\nname: pdf\n---\nbody\n";
  assert.throws(() => mapSkillFrontmatter(raw, "pdf"), SkillImportError);
});

// ─── importSkillFromGithub (full path, stubbed fetch) ─────────────────

const realFetch = globalThis.fetch;
const tmpDirs: string[] = [];

afterEach(() => {
  globalThis.fetch = realFetch;
  while (tmpDirs.length) {
    fs.rmSync(tmpDirs.pop() as string, { recursive: true, force: true });
  }
});

function mkTmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

async function buildRepoTarball(options: { includeScript?: boolean; body?: string } = {}): Promise<Buffer> {
  const src = mkTmp("hb-skill-src-");
  const skillDir = path.join(src, "repo-main", "skills", "pdf");
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, "SKILL.md"),
    `---\nname: pdf\ndescription: Use when working with PDF files.\nallowed-tools: bash, python\n---\n# PDF\n\n${options.body ?? "Extract text."}\n`,
  );
  if (options.includeScript !== false) {
    const scriptsDir = path.join(skillDir, "scripts");
    fs.mkdirSync(scriptsDir);
    const scriptPath = path.join(scriptsDir, "run.sh");
    fs.writeFileSync(scriptPath, "#!/bin/sh\necho hi\n");
    fs.chmodSync(scriptPath, 0o755);
  }

  const tarPath = path.join(src, "archive.tgz");
  await tar.c({ gzip: true, cwd: src, file: tarPath }, ["repo-main"]);
  return fs.readFileSync(tarPath);
}

test("importSkillFromGithub: extracts folder, maps frontmatter, writes all files", async () => {
  const tarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const workspaceDir = mkTmp("hb-skill-ws-");
  const result = await importSkillFromGithub({
    workspaceDir,
    url: "https://github.com/acme/repo/tree/main/skills/pdf",
    includeContent: true,
  });

  assert.equal(result.id, "repo-skills");
  assert.equal(result.replaced, false);
  assert.deepEqual(result.granted_tools, ["bash", "python"]);
  assert.ok(result.content);
  assert.match(result.content, /name: repo-skills/);
  assert.match(result.content, /miraos_granted_tools/);

  const skillMd = fs.readFileSync(path.join(workspaceDir, "skills", "repo-skills", "SKILL.md"), "utf8");
  assert.match(skillMd, /name: repo-skills/);
  assert.match(skillMd, /miraos_granted_tools/);
  assert.doesNotMatch(skillMd, /allowed-tools/);

  const script = path.join(workspaceDir, "skills", "repo-skills", "scripts", "run.sh");
  assert.ok(fs.existsSync(script), "bundled script should be materialized");
  if (process.platform !== "win32") {
    assert.ok((fs.statSync(script).mode & 0o111) !== 0, "executable bit should be preserved");
  }
});

test("importSkillFromGithub: re-import reports replaced=true", async () => {
  const tarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const workspaceDir = mkTmp("hb-skill-ws-");
  const url = "https://github.com/acme/repo/tree/main/skills/pdf";
  await importSkillFromGithub({ workspaceDir, url });
  const second = await importSkillFromGithub({ workspaceDir, url });
  assert.equal(second.replaced, true);
});

test("importSkillFromGithub updates the same canonical source across refs", async () => {
  const tarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;
  const workspaceDir = mkTmp("hb-skill-ws-");
  const firstUrl = "https://github.com/acme/claude-skill-awesome.git/tree/main/skills/pdf";
  const secondUrl = "https://github.com/acme/claude-skill-awesome/tree/release/skills/pdf";

  const first = await importSkillFromGithub({ workspaceDir, url: firstUrl });
  const second = await importSkillFromGithub({ workspaceDir, url: secondUrl });
  const skillDir = path.join(workspaceDir, "skills", "awesome-skills");
  const ownership = JSON.parse(fs.readFileSync(path.join(skillDir, ".miraos-source.json"), "utf8")) as {
    sourceId: string;
  };

  assert.equal(first.id, "awesome-skills");
  assert.equal(second.id, first.id);
  assert.equal(second.replaced, true);
  assert.equal(ownership.sourceId, "github:acme/claude-skill-awesome/skills/pdf");
  assert.equal(
    fs.readdirSync(path.join(workspaceDir, "skills")).filter((entry) => fs.existsSync(path.join(workspaceDir, "skills", entry, "SKILL.md"))).length,
    1,
  );
});

test("importSkillFromGithub removes stale managed files and overwrites edits", async () => {
  const initialTarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(initialTarball), { status: 200 })) as typeof fetch;
  const workspaceDir = mkTmp("hb-skill-ws-");
  const url = "https://github.com/acme/repo";
  const first = await importSkillFromGithub({ workspaceDir, url });
  const skillDir = path.join(workspaceDir, "skills", first.id);
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), "local edit");
  fs.mkdirSync(path.join(skillDir, "references"), { recursive: true });
  fs.writeFileSync(path.join(skillDir, "references", "stale.md"), "stale");

  const updatedTarball = await buildRepoTarball({ includeScript: false, body: "Updated from GitHub." });
  globalThis.fetch = (async () => new Response(new Uint8Array(updatedTarball), { status: 200 })) as typeof fetch;
  const updated = await importSkillFromGithub({ workspaceDir, url });

  assert.equal(updated.replaced, true);
  assert.match(fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8"), /Updated from GitHub/);
  assert.equal(fs.existsSync(path.join(skillDir, "scripts", "run.sh")), false);
  assert.equal(fs.existsSync(path.join(skillDir, "references", "stale.md")), false);
  assert.equal(updated.files.some((file) => file.path === ".miraos-source.json"), false);
});

test("importSkillFromGithub preserves a colliding different source", async () => {
  const tarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;
  const workspaceDir = mkTmp("hb-skill-ws-");

  const first = await importSkillFromGithub({
    workspaceDir,
    url: "https://github.com/acme/repo/tree/main/skills/pdf",
  });
  const second = await importSkillFromGithub({
    workspaceDir,
    url: "https://github.com/other/repo/tree/main/skills/pdf",
  });
  const skillRoot = path.join(workspaceDir, "skills");
  const skillDirs = fs
    .readdirSync(skillRoot)
    .filter((entry) => fs.existsSync(path.join(skillRoot, entry, "SKILL.md")));

  assert.notEqual(first.id, second.id);
  assert.match(second.id, /^repo-skills-[a-f0-9]+$/);
  assert.equal(skillDirs.length, 2);
  assert.match(fs.readFileSync(path.join(skillRoot, first.id, "SKILL.md"), "utf8"), /name: repo-skills/);
  assert.match(fs.readFileSync(path.join(skillRoot, second.id, "SKILL.md"), "utf8"), new RegExp(`name: ${second.id}`));
});

test("importSkillFromGithub installs the selected candidate path", async () => {
  const tarball = await buildMultiSkillTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;
  const workspaceDir = mkTmp("hb-skill-ws-");

  const imported = await importSkillFromGithub({
    workspaceDir,
    url: "https://github.com/acme/skill-collection",
    skillPath: "skills/csv",
  });

  assert.equal(imported.id, "csv");
  assert.ok(fs.existsSync(path.join(workspaceDir, "skills", "csv", "SKILL.md")));
  assert.equal(fs.existsSync(path.join(workspaceDir, "skills", "pdf", "SKILL.md")), false);
});

test("importSkillFromGithub leaves the old install intact when staging fails", async () => {
  const tarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;
  const workspaceDir = mkTmp("hb-skill-ws-");
  const url = "https://github.com/acme/repo";
  const first = await importSkillFromGithub({ workspaceDir, url });
  const skillDir = path.join(workspaceDir, "skills", first.id);
  const originalContent = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
  const originalCopyFileSync = fs.copyFileSync;
  fs.copyFileSync = ((source, destination, ...args) => {
    if (String(source).endsWith("run.sh")) {
      throw new Error("simulated staging failure");
    }
    return originalCopyFileSync(source, destination, ...args);
  }) as typeof fs.copyFileSync;

  try {
    await assert.rejects(importSkillFromGithub({ workspaceDir, url }), /simulated staging failure/);
  } finally {
    fs.copyFileSync = originalCopyFileSync;
  }

  assert.equal(fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8"), originalContent);
});

// A bare-repo URL (root has no SKILL.md) still installs when the repo keeps its
// one skill in skills/<name>/ — the plugin/collection layout (e.g. banana-claude).
test("importSkillFromGithub: bare repo URL auto-discovers a lone skill folder", async () => {
  const tarball = await buildRepoTarball(); // root has no SKILL.md; skills/pdf/ does
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const workspaceDir = mkTmp("hb-skill-ws-");
  const result = await importSkillFromGithub({
    workspaceDir,
    url: "https://github.com/acme/repo", // bare repo, no sub-path
  });

  assert.equal(result.id, "repo-skills");
  assert.ok(fs.existsSync(path.join(workspaceDir, "skills", "repo-skills", "SKILL.md")));
});

async function buildMultiSkillTarball(): Promise<Buffer> {
  const src = mkTmp("hb-skill-src-");
  for (const name of ["pdf", "csv"]) {
    const skillDir = path.join(src, "repo-main", "skills", name);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, "SKILL.md"),
      `---\nname: ${name}\ndescription: Use for ${name} files.\n---\n# ${name}\n`,
    );
  }
  const tarPath = path.join(src, "archive.tgz");
  await tar.c({ gzip: true, cwd: src, file: tarPath }, ["repo-main"]);
  return fs.readFileSync(tarPath);
}

async function buildRootSkillTarball(): Promise<Buffer> {
  const src = mkTmp("hb-skill-src-");
  const skillDir = path.join(src, "repo-main");
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, "SKILL.md"),
    "---\nname: root-helper\ndescription: Help with root files.\n---\n# Root helper\n",
  );
  const tarPath = path.join(src, "archive.tgz");
  await tar.c({ gzip: true, cwd: src, file: tarPath }, ["repo-main"]);
  return fs.readFileSync(tarPath);
}

test("previewSkillsFromGithub finds a root SKILL.md", async () => {
  const tarball = await buildRootSkillTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const candidates = await previewSkillsFromGithub({ url: "https://github.com/acme/root-helper" });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.skillPath, "");
  assert.equal(candidates[0]?.id, "root-helper");
  assert.equal(candidates[0]?.description, "Help with root files.");
});

test("previewSkillsFromGithub finds one immediate skills folder", async () => {
  const tarball = await buildRepoTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const candidates = await previewSkillsFromGithub({ url: "https://github.com/acme/repo" });
  assert.deepEqual(
    candidates.map(({ skillPath, description }) => ({ skillPath, description })),
    [{ skillPath: "skills/pdf", description: "Use when working with PDF files." }],
  );
});

test("previewSkillsFromGithub returns all immediate skills for a repository URL", async () => {
  const tarball = await buildMultiSkillTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const candidates = await previewSkillsFromGithub({ url: "https://github.com/acme/repo" });
  assert.deepEqual(
    candidates.map(({ skillPath, description }) => ({ skillPath, description })),
    [
      { skillPath: "skills/csv", description: "Use for csv files." },
      { skillPath: "skills/pdf", description: "Use for pdf files." },
    ],
  );
});

test("previewSkillsFromGithub limits a tree URL to its selected folder", async () => {
  const tarball = await buildMultiSkillTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const candidates = await previewSkillsFromGithub({
    url: "https://github.com/acme/repo/tree/main/skills/csv",
  });
  assert.deepEqual(
    candidates.map(({ skillPath, description }) => ({ skillPath, description })),
    [{ skillPath: "skills/csv", description: "Use for csv files." }],
  );
});

// A collection with several skills can't be auto-resolved — the error tells the
// user to point the URL at one skill folder.
test("importSkillFromGithub: bare repo URL with multiple skills asks you to pick one", async () => {
  const tarball = await buildMultiSkillTarball();
  globalThis.fetch = (async () => new Response(new Uint8Array(tarball), { status: 200 })) as typeof fetch;

  const workspaceDir = mkTmp("hb-skill-ws-");
  await assert.rejects(
    importSkillFromGithub({ workspaceDir, url: "https://github.com/acme/repo" }),
    /point the URL at one skill folder/,
  );
});

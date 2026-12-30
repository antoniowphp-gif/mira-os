import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { test } from "node:test";

import * as githubImport from "./workspace-github-import.js";

test("parseGithubRepositoryRef accepts bare, .git, and tree URLs", () => {
  const parseRef = githubImport.parseGithubRepositoryRef;
  assert.equal(typeof parseRef, "function", "parseGithubRepositoryRef must be exported");
  if (typeof parseRef !== "function") return;

  assert.deepEqual(parseRef("https://github.com/acme/repo"), {
    owner: "acme",
    repo: "repo",
    ref: "HEAD",
    subPath: "",
  });
  assert.deepEqual(parseRef("https://github.com/acme/repo.git"), {
    owner: "acme",
    repo: "repo",
    ref: "HEAD",
    subPath: "",
  });
  assert.deepEqual(
    parseRef("https://github.com/acme/repo/tree/release/plugins/sample"),
    { owner: "acme", repo: "repo", ref: "release", subPath: "plugins/sample" },
  );
});

test("parseGithubRepositoryRef rejects traversal and non-GitHub URLs", () => {
  const parseRef = githubImport.parseGithubRepositoryRef;
  assert.equal(typeof parseRef, "function", "parseGithubRepositoryRef must be exported");
  if (typeof parseRef !== "function") return;

  assert.throws(() =>
    parseRef("https://github.com/acme/repo/tree/main/../../outside"),
  );
  assert.throws(() => parseRef("https://gitlab.com/acme/repo"));
});

test("canonicalGithubSourceId ignores ref and .git", () => {
  const parseRef = githubImport.parseGithubRepositoryRef;
  const sourceId = githubImport.canonicalGithubSourceId;
  assert.equal(typeof parseRef, "function", "parseGithubRepositoryRef must be exported");
  assert.equal(typeof sourceId, "function", "canonicalGithubSourceId must be exported");
  if (typeof parseRef !== "function" || typeof sourceId !== "function") return;

  const first = parseRef("https://github.com/acme/repo.git/tree/main");
  const second = parseRef("https://github.com/acme/repo/tree/release");
  assert.equal(
    sourceId(first, "skills/sample"),
    sourceId(second, "skills/sample"),
  );
  assert.equal(
    sourceId(first, "skills/sample"),
    "github:acme/repo/skills/sample",
  );
});

function makeTarHeader(entryPath: string, type: string): Buffer {
  const header = Buffer.alloc(512);
  header.write(entryPath, 0, 100, "utf8");
  header.write("0000777\0", 100, 8, "ascii");
  header.write("0000000\0", 108, 8, "ascii");
  header.write("0000000\0", 116, 8, "ascii");
  header.write("00000000000\0", 124, 12, "ascii");
  header.write("00000000000\0", 136, 12, "ascii");
  header.fill(0x20, 148, 156);
  header.write(type, 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");

  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return header;
}

function makeTraversalArchive(): Buffer {
  return gzipSync(
    Buffer.concat([
      makeTarHeader("repo-main/", "5"),
      makeTarHeader("repo-main/../../outside.txt", "0"),
      Buffer.alloc(1024),
    ]),
  );
}

test("extractGithubRepositoryArchive rejects unsafe or oversized archives", async () => {
  const parseRef = githubImport.parseGithubRepositoryRef;
  const extractArchive = githubImport.extractGithubRepositoryArchive;
  assert.equal(typeof parseRef, "function", "parseGithubRepositoryRef must be exported");
  assert.equal(typeof extractArchive, "function", "extractGithubRepositoryArchive must be exported");
  if (typeof parseRef !== "function" || typeof extractArchive !== "function") return;
  const ref = parseRef("https://github.com/acme/repo");

  await assert.rejects(
    () => extractArchive(makeTraversalArchive(), ref),
    /unsafe|traversal|path|unexpected/i,
  );
  await assert.rejects(
    () =>
      extractArchive(
        { byteLength: 2 * 1024 * 1024 * 1024 + 1 } as unknown as Buffer,
        ref,
      ),
    /too large|size/i,
  );
  await assert.rejects(
    () => extractArchive(Buffer.from("not a tar archive"), ref),
  );
});

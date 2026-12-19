import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  HostFileToolError,
  isWindowsHostAbsolutePath,
  listHostDirectory,
  readHostFile,
  searchHostFiles,
  writeHostFile,
} from "./host-file-tools.js";

async function tempWorkspace(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), "hb-host-file-tools-"));
}

test("host_read_file reads local text with line paging metadata", async () => {
  const dir = await tempWorkspace();
  const file = path.join(dir, "sample.ts");
  await fs.writeFile(file, "const a = 1;\nconst b = 2;\nconst c = 3;\n", "utf8");

  const result = await readHostFile({ path: file, offset: 2, limit: 2 });
  assert.equal(result.path, file);
  assert.equal(result.total_lines, 4);
  assert.equal(result.start_line, 2);
  assert.equal(result.end_line, 3);
  assert.equal(result.content, "const b = 2;\nconst c = 3;");
  assert.equal(result.has_more, true);
  assert.equal(result.next_offset, 4);
});

test("host_list_dir lists directories before files and returns absolute paths", async () => {
  const dir = await tempWorkspace();
  await fs.mkdir(path.join(dir, "src"));
  await fs.writeFile(path.join(dir, "README.md"), "hello", "utf8");

  const result = await listHostDirectory({ path: dir });
  const entries = result.entries as Array<{ name: string; path: string; type: string }>;
  assert.deepEqual(entries.map((entry) => entry.name), ["src", "README.md"]);
  assert.equal(entries[0]?.type, "directory");
  assert.equal(entries[1]?.path, path.join(dir, "README.md"));
});

test("host_search_files finds regex matches and supports case sensitivity", async () => {
  const dir = await tempWorkspace();
  await fs.writeFile(path.join(dir, "a.txt"), "Alpha\nbeta\n", "utf8");
  await fs.writeFile(path.join(dir, "b.txt"), "alpha again\n", "utf8");

  const insensitive = await searchHostFiles({ path: dir, pattern: "^alpha" });
  assert.equal(insensitive.match_count, 2);

  const sensitive = await searchHostFiles({
    path: dir,
    pattern: "^alpha",
    case_sensitive: true,
  });
  assert.equal(sensitive.match_count, 1);
  const matches = sensitive.matches as Array<{ path: string; line: number }>;
  assert.equal(matches[0]?.path, path.join(dir, "b.txt"));
  assert.equal(matches[0]?.line, 1);
});

test("host_write_file creates parent directories only when requested", async () => {
  const dir = await tempWorkspace();
  const nested = path.join(dir, "nested", "file.txt");

  await assert.rejects(
    () => writeHostFile({ path: nested, content: "hello" }),
    (error: unknown) => error instanceof HostFileToolError && error.statusCode === 404,
  );

  const written = await writeHostFile({
    path: nested,
    content: "hello",
    create_directories: true,
  });
  assert.equal(written.created, true);
  assert.equal(await fs.readFile(nested, "utf8"), "hello");

  const overwritten = await writeHostFile({ path: nested, content: "updated" });
  assert.equal(overwritten.created, false);
  assert.equal(await fs.readFile(nested, "utf8"), "updated");
});

test("host_read_file rejects relative paths and binary files", async () => {
  await assert.rejects(
    () => readHostFile({ path: "relative.txt" }),
    (error: unknown) => error instanceof HostFileToolError && error.statusCode === 400,
  );

  const dir = await tempWorkspace();
  const binary = path.join(dir, "blob.bin");
  await fs.writeFile(binary, Buffer.from([0, 1, 2, 3]));
  await assert.rejects(
    () => readHostFile({ path: binary }),
    (error: unknown) => error instanceof HostFileToolError && error.statusCode === 415,
  );
});

test("host tools recognize only real Windows host paths, not POSIX remote paths", () => {
  assert.equal(isWindowsHostAbsolutePath("D:\\project\\file.ts"), true);
  assert.equal(isWindowsHostAbsolutePath("C:/Users/Antonio/file.txt"), true);
  assert.equal(isWindowsHostAbsolutePath("\\\\server\\share\\file.txt"), true);
  assert.equal(isWindowsHostAbsolutePath("/root"), false);
  assert.equal(isWindowsHostAbsolutePath("/home2/hostclube"), false);
  assert.equal(isWindowsHostAbsolutePath("relative.txt"), false);
});

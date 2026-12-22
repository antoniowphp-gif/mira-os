import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { createPiDocumentReadToolDefinitions } from "./pi-document-read-tool.js";

function remoteFixture(files: Record<string, string>, dirs: Record<string, string[]> = {}) {
  // The production remote adapter translates Windows-resolved SDK paths back
  // into host paths. Mirror that contract so this fixture behaves the same on
  // Windows and POSIX test runners.
  const remotePath = (absolutePath: string) => {
    const windowsPath = /^[A-Za-z]:[\\/](.*)$/.exec(absolutePath);
    return windowsPath
      ? `/${(windowsPath[1] ?? "").replace(/\\/g, "/")}`
      : path.posix.normalize(absolutePath);
  };
  const read = {
    async readFile(absolutePath: string): Promise<Buffer> {
      const content = files[remotePath(absolutePath)];
      if (content === undefined) throw new Error(`ENOENT ${absolutePath}`);
      return Buffer.from(content, "utf8");
    },
    async access(absolutePath: string): Promise<void> {
      if (files[remotePath(absolutePath)] === undefined) {
        throw new Error(`ENOENT ${absolutePath}`);
      }
    },
  };
  const ls = {
    async stat(absolutePath: string) {
      const normalizedPath = remotePath(absolutePath);
      if (dirs[normalizedPath]) return { isDirectory: () => true };
      if (files[normalizedPath] !== undefined) return { isDirectory: () => false };
      throw new Error(`ENOENT ${absolutePath}`);
    },
    async readdir(absolutePath: string) {
      return dirs[remotePath(absolutePath)] ?? [];
    },
  };
  return { read, ls };
}

test("remote document read serves remote files and directories without local fs", async () => {
  const remote = remoteFixture(
    {
      "/home2/site/index.php": "<?php\necho 'remote';\n",
    },
    {
      "/home2/site": ["index.php", "templates"],
    },
  );
  const [tool] = createPiDocumentReadToolDefinitions("/home2/site", remote);
  assert.ok(tool);

  const fileResult = await tool.execute(
    "call-1",
    { path: "index.php" },
    undefined,
    undefined,
    {} as never,
  );
  const fileText = (fileResult.content[0] as { text: string }).text;
  assert.match(fileText, /echo 'remote';/);

  const dirResult = await tool.execute(
    "call-2",
    { path: "/home2/site" },
    undefined,
    undefined,
    {} as never,
  );
  const dirText = (dirResult.content[0] as { text: string }).text;
  assert.match(dirText, /index\.php/);
  assert.match(dirText, /templates/);
});

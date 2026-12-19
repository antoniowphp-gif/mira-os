import assert from "node:assert/strict";
import test from "node:test";

import { createPiDocumentReadToolDefinitions } from "./pi-document-read-tool.js";

function remoteFixture(files: Record<string, string>, dirs: Record<string, string[]> = {}) {
  const read = {
    async readFile(absolutePath: string): Promise<Buffer> {
      const content = files[absolutePath];
      if (content === undefined) throw new Error(`ENOENT ${absolutePath}`);
      return Buffer.from(content, "utf8");
    },
    async access(absolutePath: string): Promise<void> {
      if (files[absolutePath] === undefined) throw new Error(`ENOENT ${absolutePath}`);
    },
  };
  const ls = {
    async stat(absolutePath: string) {
      if (dirs[absolutePath]) return { isDirectory: () => true };
      if (files[absolutePath] !== undefined) return { isDirectory: () => false };
      throw new Error(`ENOENT ${absolutePath}`);
    },
    async readdir(absolutePath: string) {
      return dirs[absolutePath] ?? [];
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

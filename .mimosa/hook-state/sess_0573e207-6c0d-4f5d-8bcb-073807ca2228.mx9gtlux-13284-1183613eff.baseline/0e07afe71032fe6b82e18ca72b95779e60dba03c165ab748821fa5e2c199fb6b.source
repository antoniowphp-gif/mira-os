import assert from "node:assert/strict";
import test from "node:test";

import {
  createRemoteFindOperations,
  createRemoteGrepOperations,
  createRemoteLsOperations,
  createRemoteReadOperations,
  createRemoteToolOperations,
  createRemoteWriteOperations,
  shellQuote,
  type RemoteTransport,
} from "./remote-tool-operations.js";

type ExecCall = { command: string; cwd?: string };

function fakeTransport(overrides: Partial<RemoteTransport> = {}): {
  transport: RemoteTransport;
  execCalls: ExecCall[];
  reads: string[];
  writes: Array<{ path: string; content: string | Buffer }>;
} {
  const execCalls: ExecCall[] = [];
  const reads: string[] = [];
  const writes: Array<{ path: string; content: string | Buffer }> = [];

  const transport: RemoteTransport = {
    async exec(command, options) {
      execCalls.push({ command, cwd: options.cwd });
      options.onData?.(Buffer.from("./a.ts\n./b.ts\n"));
      return { exitCode: 0 };
    },
    async readFile(path) {
      reads.push(path);
      return Buffer.from("remote contents");
    },
    async writeFile(path, content) {
      writes.push({ path, content });
    },
    async ensureDirectory() {},
    async statType() {
      return "file";
    },
    async readdir() {
      return ["a.ts", "b.ts"];
    },
    ...overrides,
  };

  return { transport, execCalls, reads, writes };
}

test("shellQuote survives spaces, quotes and dollar signs", () => {
  assert.equal(shellQuote("/tmp/plain"), "'/tmp/plain'");
  assert.equal(shellQuote("/tmp/with space"), "'/tmp/with space'");
  assert.equal(shellQuote("/tmp/it's"), "'/tmp/it'\\''s'");
  // A `$` must not expand on the host.
  assert.equal(shellQuote("/tmp/$HOME"), "'/tmp/$HOME'");
});

test("read operations go to the host, and relative paths are refused", async () => {
  const { transport, reads } = fakeTransport();
  const ops = createRemoteReadOperations(transport);

  const buffer = await ops.readFile("/home/ana/project/index.ts");
  assert.equal(buffer.toString(), "remote contents");
  assert.deepEqual(reads, ["/home/ana/project/index.ts"]);

  // A relative path would resolve against the LOCAL cwd — the exact bug this
  // guard exists to prevent.
  await assert.rejects(
    () => ops.readFile("project/index.ts"),
    /must be absolute/i,
  );
});

test("remote file operations translate Windows-resolved paths to host paths", async () => {
  const { transport, reads, execCalls } = fakeTransport();
  const read = createRemoteReadOperations(transport);
  await read.readFile("C:\\home\\ana\\project\\src\\index.ts");
  assert.deepEqual(reads, ["/home/ana/project/src/index.ts"]);

  const bash = createRemoteToolOperations(transport).bash;
  await bash.exec("pwd", "C:\\home\\ana\\project", { onData: () => {} });
  assert.deepEqual(execCalls, [
    { command: "pwd", cwd: "/home/ana/project" },
  ]);
});

test("write operations create directories and write on the host", async () => {
  const dirs: string[] = [];
  const { transport, writes } = fakeTransport({
    async ensureDirectory(dir) {
      dirs.push(dir);
    },
  });
  const ops = createRemoteWriteOperations(transport);

  await ops.mkdir("/home/ana/project/src");
  await ops.writeFile("/home/ana/project/src/new.ts", "export {};\n");

  assert.deepEqual(dirs, ["/home/ana/project/src"]);
  assert.deepEqual(writes, [
    { path: "/home/ana/project/src/new.ts", content: "export {};\n" },
  ]);
});

test("ls operations map remote stats onto the isDirectory contract", async () => {
  const { transport } = fakeTransport({
    async statType(path) {
      return path === "/home/ana/project" ? "directory" : "file";
    },
  });
  const ops = createRemoteLsOperations(transport);

  await assert.doesNotReject(async () => {
    await ops.stat("/home/ana/project");
  });
  const stat = await ops.stat("/home/ana/project");
  assert.equal(stat.isDirectory(), true);

  const fileStat = await ops.stat("/home/ana/project/a.ts");
  assert.equal(fileStat.isDirectory(), false);

  assert.deepEqual(await ops.readdir("/home/ana/project"), ["a.ts", "b.ts"]);
  assert.equal(await ops.exists("/home/ana/project"), true);
});

test("a missing remote path reports ENOENT rather than an empty success", async () => {
  const { transport } = fakeTransport({
    async statType() {
      return "missing";
    },
  });

  const ls = createRemoteLsOperations(transport);
  await assert.rejects(
    async () => {
      await ls.stat("/home/ana/gone");
    },
    /ENOENT: no such file or directory/,
  );

  const read = createRemoteReadOperations(transport);
  await assert.rejects(
    async () => {
      await read.access("/home/ana/gone");
    },
    /ENOENT: no such file or directory/,
  );

  const grep = createRemoteGrepOperations(transport);
  await assert.rejects(
    async () => {
      await grep.isDirectory("/home/ana/gone");
    },
    /ENOENT: no such file or directory/,
  );
});

test("find runs the search on the host and strips the leading ./", async () => {
  const { transport, execCalls } = fakeTransport();
  const ops = createRemoteFindOperations(transport);

  const matches = await ops.glob("*.ts", "/home/ana/project", {
    ignore: ["node_modules"],
    limit: 50,
  });

  assert.deepEqual(matches, [
    "/home/ana/project/a.ts",
    "/home/ana/project/b.ts",
  ]);
  const call = execCalls[0];
  assert.ok(call, "expected one remote exec");
  assert.match(call.command, /^cd '\/home\/ana\/project'/);
  assert.match(call.command, /-name 'node_modules' -prune -o/);
  assert.match(call.command, /-name '\*\.ts'/);
  assert.match(call.command, /head -n 50/);
  assert.equal(call.cwd, "/home/ana/project");
});

test("find treats a non-zero find exit as empty only when nothing matched", async () => {
  const { transport } = fakeTransport({
    async exec() {
      return { exitCode: 1 };
    },
  });
  const ops = createRemoteFindOperations(transport);
  assert.deepEqual(
    await ops.glob("*.ts", "/home/ana/project", { ignore: [], limit: 10 }),
    [],
  );
});

test("grep refuses to feed binary files to the model as text", async () => {
  const { transport } = fakeTransport({
    async readFile() {
      return Buffer.from([0x00, 0x01, 0x02, 0x00]);
    },
  });
  const ops = createRemoteGrepOperations(transport);
  assert.equal(await ops.readFile("/home/ana/project/binary.bin"), "");
});

test("bash operations forward the remote cwd, timeout and streamed output", async () => {
  const seen: Array<{ cwd?: string; timeout?: number }> = [];
  const chunks: string[] = [];
  const { transport } = fakeTransport({
    async exec(_command, options) {
      seen.push({ cwd: options.cwd, timeout: options.timeout });
      options.onData?.(Buffer.from("hello"));
      return { exitCode: 7 };
    },
  });
  const ops = createRemoteToolOperations(transport);

  const result = await ops.bash.exec("ls -la", "/home/ana/project", {
    onData: (chunk) => chunks.push(chunk.toString()),
    timeout: 5000,
  });

  assert.equal(result.exitCode, 7);
  assert.deepEqual(chunks, ["hello"]);
  assert.deepEqual(seen, [{ cwd: "/home/ana/project", timeout: 5000 }]);
});

test("createRemoteToolOperations wires every coding tool", () => {
  const { transport } = fakeTransport();
  const ops = createRemoteToolOperations(transport);
  for (const key of ["bash", "read", "write", "edit", "grep", "find", "ls"] as const) {
    assert.ok(ops[key], `${key} operations must exist`);
  }
});

test("remote image reads advertise a MIME so the agent gets the picture", async () => {
  const { transport } = fakeTransport({
    async statType() {
      return "file";
    },
    async readFile() {
      return Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    },
  });
  const ops = createRemoteReadOperations(transport);

  // The pi `read` tool serves bytes inline ONLY when this returns a type. It
  // used to return undefined for every remote path, so an SSH agent could not
  // view a screenshot the browser had written on the host.
  assert.equal(await ops.detectImageMimeType?.("/tmp/shot.png"), "image/png");
  assert.equal(await ops.detectImageMimeType?.("/tmp/shot.JPEG"), "image/jpeg");
  assert.equal(await ops.detectImageMimeType?.("/tmp/anim.gif"), "image/gif");
  assert.equal(await ops.detectImageMimeType?.("/tmp/anim.webp"), "image/webp");
  assert.equal(await ops.detectImageMimeType?.("/tmp/notes.txt"), null);
});
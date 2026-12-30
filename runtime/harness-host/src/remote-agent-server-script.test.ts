import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createRemoteAgentServerSource,
  REMOTE_AGENT_SERVER_PROTOCOL,
  REMOTE_AGENT_SERVER_VERSION,
} from "./remote-agent-server-script.js";
import {
  parseNodeMajorVersion,
  remoteNodeTarballName,
  resolveRemoteNodePlatform,
} from "./remote-agent-transport.js";

test("remote node platform mapping and version parsing", () => {
  assert.deepEqual(resolveRemoteNodePlatform("Linux", "x86_64"), {
    platform: "linux",
    arch: "x64",
  });
  assert.deepEqual(resolveRemoteNodePlatform("Linux", "aarch64"), {
    platform: "linux",
    arch: "arm64",
  });
  assert.deepEqual(resolveRemoteNodePlatform("Darwin", "arm64"), {
    platform: "darwin",
    arch: "arm64",
  });
  assert.equal(resolveRemoteNodePlatform("MINGW64_NT", "x86_64"), null);
  assert.equal(resolveRemoteNodePlatform("Linux", "i686"), null);
  assert.equal(
    remoteNodeTarballName("v22.24.0", { platform: "linux", arch: "x64" }),
    "node-v22.24.0-linux-x64.tar.gz",
  );
  assert.equal(parseNodeMajorVersion("v22.24.0\n"), 22);
  assert.equal(parseNodeMajorVersion("not-a-version"), null);
});

test("embedded remote server speaks the handshake and JSON-line RPC protocol", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "miraos-remote-server-test-"));
  const scriptPath = path.join(dir, "miraos-remote-server.mjs");
  await fs.writeFile(scriptPath, createRemoteAgentServerSource(), "utf8");

  const child = spawn(process.execPath, [scriptPath, "--stdio"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let buffer = "";
  let stderr = "";
  const waiters = new Map<number, (message: Record<string, unknown>) => void>();
  const events: Array<Record<string, unknown>> = [];
  let nextId = 1;

  let resolveHello!: (message: Record<string, unknown>) => void;
  const helloPromise = new Promise<Record<string, unknown>>((resolve) => {
    resolveHello = resolve;
  });

  const handleLine = (line: string) => {
    if (!line.trim().startsWith("{")) return;
    const message = JSON.parse(line) as Record<string, unknown>;
    if (message.type === "miraos-remote-hello") {
      resolveHello(message);
      return;
    }
    if (message.type === "miraos-remote-event") {
      events.push(message);
      return;
    }
    if (message.type === "miraos-remote-response") {
      const waiter = waiters.get(Number(message.id));
      if (waiter) {
        waiters.delete(Number(message.id));
        waiter(message);
      }
    }
  };

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    while (true) {
      const index = buffer.indexOf("\n");
      if (index < 0) break;
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      handleLine(line);
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  const request = (
    method: string,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(id);
        reject(new Error(`Timed out waiting for ${method}. stderr=${stderr}`));
      }, 10_000);
      waiters.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      child.stdin.write(`${JSON.stringify({ type: "miraos-remote-request", id, method, params })}\n`);
    });
  };

  try {
    const hello = await Promise.race([
      helloPromise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`No hello. stderr=${stderr}`)), 10_000),
      ),
    ]);
    assert.equal(hello.protocol, REMOTE_AGENT_SERVER_PROTOCOL);
    assert.equal(hello.version, REMOTE_AGENT_SERVER_VERSION);

    child.stdin.write(
      `${JSON.stringify({ type: "miraos-remote-hello-ack", protocol: REMOTE_AGENT_SERVER_PROTOCOL })}\n`,
    );

    const targetFile = path.join(dir, "nested", "hello.txt");
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    const written = await request("writeFile", {
      path: targetFile,
      dataBase64: Buffer.from("miraos remote rpc", "utf8").toString("base64"),
    });
    assert.equal(written.ok, true);

    const read = await request("readFile", { path: targetFile });
    assert.equal(read.ok, true);
    assert.equal(
      Buffer.from((read.result as { dataBase64: string }).dataBase64, "base64").toString("utf8"),
      "miraos remote rpc",
    );

    const stat = await request("statType", { path: targetFile });
    assert.deepEqual(stat.result, { kind: "file" });

    const list = await request("readdir", { path: path.dirname(targetFile) });
    assert.deepEqual((list.result as { entries: string[] }).entries, ["hello.txt"]);

    if (process.platform !== "win32") {
      const execResult = await request("exec", { command: "printf remote-ok" });
      assert.equal(execResult.ok, true);
      const eventData = events
        .filter((event) => event.requestId === nextId - 1)
        .map((event) => Buffer.from(String(event.dataBase64), "base64").toString("utf8"))
        .join("");
      assert.match(eventData, /remote-ok/);
    }
  } finally {
    child.stdin.end();
    child.kill();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

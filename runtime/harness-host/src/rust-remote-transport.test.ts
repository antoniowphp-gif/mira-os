import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { RustRemoteTransport } from "./rust-remote-transport.js";

const FAKE_SIDECAR = String.raw`
import readline from "node:readline";

const files = new Map();
const dirs = new Set(["/"]);
const longRuns = new Map();

function send(value) {
  process.stdout.write(JSON.stringify(value) + "\n");
}
function sendData(id, text) {
  send({
    jsonrpc: "2.0",
    method: "exec_data",
    params: { request_id: id, data_base64: Buffer.from(text, "utf8").toString("base64") },
  });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "cancel") {
    const id = msg.params?.request_id;
    const pending = longRuns.get(id);
    if (pending) {
      clearTimeout(pending);
      longRuns.delete(id);
      send({ jsonrpc: "2.0", id, error: { code: -32000, message: "The remote command was cancelled." } });
    }
    return;
  }
  const { id, method, params } = msg;
  const ok = (result) => send({ jsonrpc: "2.0", id, result });
  const fail = (message) => send({ jsonrpc: "2.0", id, error: { code: -32000, message } });
  if (method === "connect") return ok(true);
  if (method === "close") return ok(true);
  if (method === "exec") {
    if (String(params.command).startsWith("sleep ")) {
      const timer = setTimeout(() => {
        longRuns.delete(id);
        sendData(id, "late");
        ok({ exit_code: 0 });
      }, 5_000);
      longRuns.set(id, timer);
      return;
    }
    sendData(id, "hello ");
    sendData(id, "world");
    return ok({ exit_code: 0 });
  }
  if (method === "read_file") {
    const content = files.get(params.path);
    if (content === undefined) return fail("No such file");
    return ok({ data_base64: Buffer.from(content).toString("base64") });
  }
  if (method === "write_file") {
    files.set(params.path, Buffer.from(params.data_base64, "base64"));
    return ok(true);
  }
  if (method === "ensure_directory") {
    dirs.add(params.path);
    return ok(true);
  }
  if (method === "stat_type") {
    if (dirs.has(params.path)) return ok("directory");
    if (files.has(params.path)) return ok("file");
    return ok("missing");
  }
  if (method === "readdir") {
    const prefix = params.path.endsWith("/") ? params.path : params.path + "/";
    const entries = [...files.keys()]
      .filter((file) => file.startsWith(prefix))
      .map((file) => file.slice(prefix.length).split("/")[0]);
    return ok({ entries: [...new Set(entries)] });
  }
  return send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
});
`;

function withFakeSidecar(): {
  transport: RustRemoteTransport;
  cleanup: () => Promise<void>;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-rust-remote-"));
  const scriptPath = path.join(dir, "fake-sidecar.mjs");
  fs.writeFileSync(scriptPath, FAKE_SIDECAR, "utf8");
  const transport = new RustRemoteTransport(
    { host: "127.0.0.1", port: 22, username: "tester", password: "secret" },
    process.execPath,
    { binaryArgs: [scriptPath], env: process.env },
  );
  return {
    transport,
    cleanup: async () => {
      await transport.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("RustRemoteTransport speaks the sidecar protocol for exec and SFTP ops", async () => {
  const { transport, cleanup } = withFakeSidecar();
  try {
    await transport.writeFile("/home/tester/hello.txt", "olá mundo");
    assert.equal(await transport.statType("/home/tester/hello.txt"), "file");
    assert.equal(await transport.statType("/home/tester"), "missing");
    await transport.ensureDirectory("/home/tester");
    assert.equal(await transport.statType("/home/tester"), "directory");
    assert.deepEqual(await transport.readdir("/home/tester"), ["hello.txt"]);
    assert.equal((await transport.readFile("/home/tester/hello.txt")).toString("utf8"), "olá mundo");

    const chunks: Buffer[] = [];
    const result = await transport.exec("printf hi", {
      cwd: "/home/tester",
      timeout: 5_000,
      onData: (chunk) => chunks.push(chunk),
    });
    assert.equal(result.exitCode, 0);
    assert.equal(Buffer.concat(chunks).toString("utf8"), "hello world");
  } finally {
    await cleanup();
  }
});

test("RustRemoteTransport abort sends cancel and leaves the connection usable", async () => {
  const { transport, cleanup } = withFakeSidecar();
  try {
    const controller = new AbortController();
    const execPromise = transport.exec("sleep 5", {
      cwd: "/home/tester",
      timeout: 30_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(execPromise, /cancelled/);

    // The sidecar connection must survive a cancelled exec.
    await assert.rejects(transport.readFile("/missing"), /No such file/);
    await transport.writeFile("/home/tester/after-cancel.txt", "ok");
    assert.equal(
      (await transport.readFile("/home/tester/after-cancel.txt")).toString("utf8"),
      "ok",
    );
  } finally {
    await cleanup();
  }
});

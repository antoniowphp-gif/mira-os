/**
 * Embedded source of the MiraOS remote agent server.
 *
 * The desktop/runtime deploys this single-file Node.js server to the remote
 * host at `~/.miraos/server/miraos-remote-server.mjs` over SSH, then launches
 * it through the same SSH connection (`node ... --stdio`). Communication is
 * JSON-lines RPC over the channel's stdin/stdout, mirroring the zcode remote
 * server model: install once, handshake, then serve every workspace operation
 * from the remote process instead of opening SFTP/exec channels per call.
 *
 * The source is embedded (instead of shipped as a separate asset) so the
 * harness-host bundle always carries the exact server version it deploys.
 */
export const REMOTE_AGENT_SERVER_PROTOCOL = 1;
export const REMOTE_AGENT_SERVER_VERSION = "1.0.0";

const SERVER_SOURCE_TEMPLATE = `import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";

const VERSION = "__VERSION__";
const PROTOCOL = 1;

/** @type {Map<number, import("node:child_process").ChildProcessWithoutNullStreams>} */
const runningChildren = new Map();
let acked = false;
let inputBuffer = "";

function send(message) {
  try {
    process.stdout.write(JSON.stringify(message) + "\\n");
  } catch {
    // stdout closed: the parent is gone.
  }
}

function reply(id, result) {
  send({ type: "miraos-remote-response", id, ok: true, result });
}

function replyError(id, error) {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : undefined;
  send({
    type: "miraos-remote-response",
    id,
    ok: false,
    error: code ? { message, code } : { message }
  });
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\\\''") + "'";
}

function handleExec(id, params) {
  const command = String(params && params.command ? params.command : "");
  const cwd = params && typeof params.cwd === "string" && params.cwd.length > 0 ? params.cwd : undefined;
  const wrapped = cwd ? "cd " + shellQuote(cwd) + " && " + command : command;
  const child = spawn("bash", ["-lc", wrapped], {
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  runningChildren.set(id, child);
  let settled = false;
  const cleanup = () => {
    runningChildren.delete(id);
  };
  const finish = (exitCode, signal) => {
    if (settled) return;
    settled = true;
    cleanup();
    reply(id, { exitCode: typeof exitCode === "number" ? exitCode : null, signal: signal || null });
  };
  const fail = (error) => {
    if (settled) return;
    settled = true;
    cleanup();
    replyError(id, error);
  };
  const forward = (stream) => (chunk) => {
    send({
      type: "miraos-remote-event",
      event: "exec-data",
      requestId: id,
      stream,
      dataBase64: Buffer.from(chunk).toString("base64")
    });
  };
  child.stdout.on("data", forward("stdout"));
  child.stderr.on("data", forward("stderr"));
  child.on("error", (error) => fail(error));
  child.on("close", (code, signal) => finish(code, signal));
}

async function handleRequest(id, method, params) {
  try {
    if (method === "exec") {
      handleExec(id, params || {});
      return;
    }
    const input = params || {};
    if (method === "readFile") {
      const data = await fs.readFile(String(input.path));
      reply(id, { dataBase64: data.toString("base64") });
      return;
    }
    if (method === "writeFile") {
      const data = Buffer.from(String(input.dataBase64 || ""), "base64");
      await fs.writeFile(String(input.path), data);
      reply(id, {});
      return;
    }
    if (method === "ensureDirectory") {
      await fs.mkdir(String(input.path), { recursive: true });
      reply(id, {});
      return;
    }
    if (method === "statType") {
      try {
        const stats = await fs.stat(String(input.path));
        reply(id, { kind: stats.isDirectory() ? "directory" : "file" });
      } catch (error) {
        if (error && error.code === "ENOENT") {
          reply(id, { kind: "missing" });
        } else {
          throw error;
        }
      }
      return;
    }
    if (method === "readdir") {
      const entries = await fs.readdir(String(input.path));
      reply(id, { entries: entries.filter((name) => name !== "." && name !== "..") });
      return;
    }
    throw new Error("Unknown remote method: " + method);
  } catch (error) {
    replyError(id, error);
  }
}

function cancelRequest(id) {
  const child = runningChildren.get(id);
  if (!child) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // already gone
  }
  const timer = setTimeout(() => {
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
  }, 2000);
  timer.unref?.();
}

function shutdown() {
  for (const child of runningChildren.values()) {
    try {
      child.kill("SIGTERM");
    } catch {
      // already gone
    }
  }
  process.exit(0);
}

function handleLine(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (!message || typeof message !== "object") return;
  if (message.type === "miraos-remote-hello-ack") {
    acked = true;
    return;
  }
  if (message.type === "miraos-remote-request") {
    if (!acked) return;
    void handleRequest(message.id, message.method, message.params);
    return;
  }
  if (message.type === "miraos-remote-cancel") {
    cancelRequest(message.id);
    return;
  }
  if (message.type === "miraos-remote-shutdown") {
    shutdown();
  }
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  inputBuffer += chunk;
  while (true) {
    const index = inputBuffer.indexOf("\\n");
    if (index < 0) break;
    const line = inputBuffer.slice(0, index).trim();
    inputBuffer = inputBuffer.slice(index + 1);
    if (line) handleLine(line);
  }
});
process.stdin.on("end", shutdown);
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

send({
  type: "miraos-remote-hello",
  protocol: PROTOCOL,
  version: VERSION,
  platform: process.platform,
  arch: process.arch,
  home: os.homedir(),
  pid: process.pid
});
`;

export function createRemoteAgentServerSource(): string {
  return SERVER_SOURCE_TEMPLATE.replace("__VERSION__", REMOTE_AGENT_SERVER_VERSION);
}

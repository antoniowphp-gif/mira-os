/**
 * Integration test for the HARNESS transport — the object the pi tools are
 * handed when a run carries `remote_ssh`.
 *
 * It runs a real ssh2 server in-process and drives `SshRemoteTransport` through
 * the paths that matter for a remote workspace: the handshake, a streaming
 * `exec` (bash runs ON the host), path quoting, and an auth rejection that must
 * surface as an error rather than a silent local fallback.
 *
 * This is the layer that was missing from the staged runtime while the agent
 * kept listing local paths, so it is worth an end-to-end check.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import ssh2 from "ssh2";

import { shellQuote } from "./remote-tool-operations.js";
import {
  preflightRemoteWorkspace,
  SshRemoteTransport,
} from "./remote-ssh-transport.js";

const { Server } = ssh2;

const TEST_USER = "miraos";
const TEST_PASSWORD = "correct-horse";

test("remote workspace preflight verifies the directory and closes a failed connection", async () => {
  const calls: string[] = [];
  const transport = {
    async connect() {
      calls.push("connect");
    },
    async statType(remotePath: string) {
      calls.push(`stat:${remotePath}`);
      return "file" as const;
    },
    async close() {
      calls.push("close");
    },
  };

  await assert.rejects(
    () => preflightRemoteWorkspace(transport, "/home/miraos/project"),
    /does not exist or is not a directory/,
  );
  assert.deepEqual(calls, [
    "connect",
    "stat:/home/miraos/project",
    "close",
  ]);
});

function generateHostKey(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-harness-key-"));
  const keyPath = path.join(dir, "hostkey");
  const keygen =
    process.platform === "win32"
      ? [
          "C:\\Windows\\System32\\OpenSSH\\ssh-keygen.exe",
          "C:\\Program Files\\Git\\usr\\bin\\ssh-keygen.exe",
        ].find((candidate) => fs.existsSync(candidate))
      : "/usr/bin/ssh-keygen";
  if (!keygen) {
    throw new Error("ssh-keygen not available to build a test host key");
  }
  execFileSync(keygen, ["-t", "ed25519", "-N", "", "-f", keyPath], {
    stdio: "ignore",
  });
  const privateKey = fs.readFileSync(keyPath, "utf8");
  fs.rmSync(dir, { recursive: true, force: true });
  return privateKey;
}

/** Same POSIX quoting the transport applies, so assertions describe exactly what
 *  the host receives rather than a hand-waved substring. */
function quote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function expectRemoteCommand(cwd: string, command: string): string {
  return `bash -lc ${quote(`cd ${quote(cwd)} && ${command}`)}`;
}

/**
 * A server whose `exec` echoes the received command. That is enough to prove the
 * command reached the HOST and that its output streams back — which is exactly
 * what "bash runs remotely" means.
 */
function startEchoServer(hostKey: string): Promise<{
  port: number;
  commands: string[];
  close: () => Promise<void>;
}> {
  const commands: string[] = [];
  return new Promise((resolve, reject) => {
    const server = new Server({ hostKeys: [hostKey] }, (client) => {
      client.on("authentication", (ctx) => {
        if (
          ctx.method === "password" &&
          ctx.username === TEST_USER &&
          ctx.password === TEST_PASSWORD
        ) {
          ctx.accept();
          return;
        }
        ctx.reject(["password"]);
      });
      client.on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("exec", (acceptExec, _reject, info) => {
            const stream = acceptExec();
            commands.push(info.command);
            stream.write(`ran: ${info.command}`);
            stream.exit(0);
            stream.end();
          });
        });
      });
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("test server did not bind a port"));
        return;
      }
      resolve({
        port: address.port,
        commands,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

test("exec runs on the host, streams output, and applies the remote cwd", async () => {
  const server = await startEchoServer(generateHostKey());

  const transport = new SshRemoteTransport({
    host: "127.0.0.1",
    port: server.port,
    username: TEST_USER,
    password: TEST_PASSWORD,
    commandTimeoutMs: 10_000,
  });

  try {
    const chunks: string[] = [];
    const result = await transport.exec("ls -la", {
      cwd: "/home/miraos/project",
      timeout: 5000,
      onData: (chunk) => chunks.push(chunk.toString()),
    });

    assert.equal(result.exitCode, 0);
    // Output came back from the host.
    assert.match(chunks.join(""), /ran:/);
    // The command was wrapped so the AGENT's cwd applies on the host — a bare
    // `ls` would run in the login directory instead.
    const received = server.commands.at(-1) ?? "";
    assert.equal(received, expectRemoteCommand("/home/miraos/project", "ls -la"));
  } finally {
    await transport.close();
    await server.close();
  }
});

test("quoting survives paths and arguments that would otherwise break out", async () => {
  const server = await startEchoServer(generateHostKey());
  const transport = new SshRemoteTransport({
    host: "127.0.0.1",
    port: server.port,
    username: TEST_USER,
    password: TEST_PASSWORD,
    commandTimeoutMs: 10_000,
  });

  try {
    const tricky = "/home/ana/it's a $HOME/project";
    await transport.exec(`cd ${shellQuote(tricky)} && pwd`);

    const received = server.commands.at(-1) ?? "";
    // `$HOME` stays literal: the host must not expand it, or the path would
    // silently point somewhere else entirely.
    assert.ok(received.includes("$HOME/project"), received);
    // No cwd was given, so the command is wrapped once, without a `cd`. The
    // equality check subsumes the escaping: the built string IS the escaping
    // rule, so an unescaped apostrophe could never match it.
    assert.equal(received, `bash -lc ${quote(`cd ${shellQuote(tricky)} && pwd`)}`);
  } finally {
    await transport.close();
    await server.close();
  }
});

test("a wrong password fails loudly instead of running anything locally", async () => {
  const server = await startEchoServer(generateHostKey());
  const transport = new SshRemoteTransport({
    host: "127.0.0.1",
    port: server.port,
    username: TEST_USER,
    password: "wrong-password",
    commandTimeoutMs: 5_000,
  });

  try {
    await assert.rejects(() => transport.exec("echo hi", {}));
    // Nothing reached the host's command surface.
    assert.deepEqual(server.commands, []);
  } finally {
    await transport.close();
    await server.close();
  }
});
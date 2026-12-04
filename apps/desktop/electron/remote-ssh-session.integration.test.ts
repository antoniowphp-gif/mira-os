/**
 * End-to-end transport test against a REAL ssh2 server running in-process.
 *
 * The unit tests cover the pure decisions (auth shape, path resolution, error
 * text). This one proves the thing that actually matters: a password-authenticated
 * session opens, `exec` returns real command output, SFTP lists a directory over
 * the SAME connection, and disconnect tears the client down. Without this, the
 * transport could typecheck and still never work against a live host.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import ssh2 from "ssh2";

import { RemoteSshSessionManager } from "./remote-ssh-session.js";

const { Server } = ssh2;

function generateHostKey(): { privateKey: string; publicKey: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-ssh-key-"));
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
  const publicKey = fs.readFileSync(`${keyPath}.pub`, "utf8").trim();
  fs.rmSync(dir, { recursive: true, force: true });
  return { privateKey, publicKey };
}

const TEST_USER = "miraos";
const TEST_PASSWORD = "correct-horse";

/**
 * A tiny SFTP server: just enough to answer readdir for one directory. Real
 * filesystem access is unnecessary — what is under test is that our client
 * opens the SFTP subsystem on the live connection and maps entries correctly.
 */
function startTestServer(hostKey: string): Promise<{
  port: number;
  dropConnection: () => void;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    let dropActiveConnection: (() => void) | null = null;
    const server = new Server({ hostKeys: [hostKey] }, (client) => {
      dropActiveConnection = () => client.end();
      client.on("authentication", (ctx) => {
        if (ctx.method === "password") {
          if (ctx.username === TEST_USER && ctx.password === TEST_PASSWORD) {
            ctx.accept();
            return;
          }
          ctx.reject();
          return;
        }
        ctx.reject(["password"]);
      });

      client.on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("exec", (acceptExec) => {
            const stream = acceptExec();
            stream.write("hello-from-remote");
            stream.exit(0);
            stream.end();
          });
          session.on("sftp", (acceptSftp) => {
            const sftp = acceptSftp();
            const dirAttrs = {
              mode: 0o040755,
              size: 0,
              mtime: 1_700_000_000,
              atime: 1_700_000_000,
              uid: 0,
              gid: 0,
            };
            const fileAttrs = {
              mode: 0o100644,
              size: 42,
              mtime: 1_700_000_100,
              atime: 1_700_000_100,
              uid: 0,
              gid: 0,
            };
            // The SFTP client walks OPENDIR (get a handle) → READDIR until EOF
            // → CLOSE. Answering entries AND EOF in the same packet makes the
            // client re-issue READDIR forever, which is exactly the hang the
            // first version of this test produced.
            let drained = false;
            sftp.on("OPENDIR", (reqid: number) => {
              sftp.handle(reqid, Buffer.from("test-handle"));
            });
            sftp.on("READDIR", (reqid: number) => {
              if (drained) {
                sftp.status(reqid, 1 /* EOF */);
                return;
              }
              drained = true;
              sftp.name(reqid, [
                { filename: "src", longname: "src", attrs: dirAttrs },
                {
                  filename: "README.md",
                  longname: "README.md",
                  attrs: fileAttrs,
                },
              ]);
              sftp.status(reqid, 0 /* OK */);
            });
            sftp.on("CLOSE", (reqid: number) => {
              drained = false;
              sftp.status(reqid, 0 /* OK */);
            });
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
        dropConnection: () => {
          if (!dropActiveConnection) {
            throw new Error("test SSH client is not connected");
          }
          dropActiveConnection();
        },
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

test("a live SSH session connects, execs, lists over SFTP, and disconnects", async (t) => {
  const { privateKey } = generateHostKey();
  const server = await startTestServer(privateKey);
  t.after(async () => {
    await server.close();
  });

  const manager = new RemoteSshSessionManager();
  t.after(async () => {
    await manager.disconnectAll();
  });

  const info = await manager.connect({
    sessionId: "session-1",
    profileId: "miraos@127.0.0.1:22",
    label: "Test host",
    host: "127.0.0.1",
    port: server.port,
    username: TEST_USER,
    authMethod: "password",
    password: TEST_PASSWORD,
  });

  assert.equal(info.state, "connected");
  assert.equal(info.host, "127.0.0.1");

  // exec — the command actually ran remotely.
  const result = await manager.exec("session-1", "echo hi");
  assert.equal(result.stdout, "hello-from-remote");
  assert.equal(result.exitCode, 0);

  // SFTP rides the same session: no second connect, no second password.
  const listing = await manager.listDirectory("session-1", "/home/miraos");
  assert.equal(listing.path, "/home/miraos");
  assert.equal(listing.parentPath, "/home");
  // Directories sort before files.
  assert.deepEqual(
    listing.entries.map((entry) => entry.name),
    ["src", "README.md"],
  );
  assert.equal(listing.entries[0]?.isDirectory, true);
  assert.equal(listing.entries[1]?.isDirectory, false);
  assert.equal(listing.entries[1]?.size, 42);

  // Teardown removes the session, and further use reports it clearly.
  await manager.disconnect("session-1");
  assert.deepEqual(manager.listSessions(), []);
  await assert.rejects(
    () => manager.exec("session-1", "echo hi"),
    /no longer open/i,
  );
});

test("a dropped SSH session notifies subscribers that it is no longer connected", async (t) => {
  const { privateKey } = generateHostKey();
  const server = await startTestServer(privateKey);
  t.after(async () => {
    await server.close();
  });

  const manager = new RemoteSshSessionManager();
  t.after(async () => {
    await manager.disconnectAll();
  });

  let resolveClosed!: (session: { sessionId: string; state: string }) => void;
  const closed = new Promise<{ sessionId: string; state: string }>((resolve) => {
    resolveClosed = resolve;
  });
  const unsubscribe = manager.onSessionChange((session) => {
    if (session.state === "closed") {
      resolveClosed(session);
    }
  });
  t.after(unsubscribe);

  const info = await manager.connect({
    sessionId: "session-dropped",
    profileId: "miraos@127.0.0.1:22",
    label: "Test host",
    host: "127.0.0.1",
    port: server.port,
    username: TEST_USER,
    authMethod: "password",
    password: TEST_PASSWORD,
  });
  assert.equal(info.state, "connected");

  server.dropConnection();
  const closedSession = await closed;

  assert.equal(closedSession.sessionId, "session-dropped");
  assert.equal(closedSession.state, "closed");
});

test("a wrong password is rejected with an actionable message", async (t) => {
  const { privateKey } = generateHostKey();
  const server = await startTestServer(privateKey);
  t.after(async () => {
    await server.close();
  });

  const manager = new RemoteSshSessionManager();
  t.after(async () => {
    await manager.disconnectAll();
  });

  await assert.rejects(
    () =>
      manager.connect({
        sessionId: "session-bad",
        profileId: "miraos@127.0.0.1:22",
        label: "Test host",
        host: "127.0.0.1",
        port: server.port,
        username: TEST_USER,
        authMethod: "password",
        password: "wrong-password",
      }),
    /rejected the credentials/i,
  );

  // A failed connect must not leave a half-open session behind.
  assert.deepEqual(manager.listSessions(), []);
});
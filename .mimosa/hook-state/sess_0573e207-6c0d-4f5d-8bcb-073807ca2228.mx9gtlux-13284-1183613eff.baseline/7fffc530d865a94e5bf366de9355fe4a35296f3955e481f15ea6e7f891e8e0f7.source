/**
 * Live SSH sessions. One `ssh2` Client per session; SFTP is opened lazily on
 * the SAME connection — that is the whole point of the transport, so a file
 * browse never opens a second connection (and never needs a second password).
 *
 * Errors are surfaced as plain messages, never raw ssh2 internals: "All
 * configured authentication methods failed" is what the user needs; a stack
 * from inside the crypto layer is not.
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client, type FileEntryWithStats, type SFTPWrapper } from "ssh2";

import type {
  RemoteSshAuthMethod,
  RemoteSshDirectoryEntry,
  RemoteSshDirectoryListing,
  RemoteSshExecResult,
  RemoteSshSessionInfo,
} from "../shared/remote-ssh-protocol.js";

const CONNECT_TIMEOUT_MS = 20_000;
const EXEC_TIMEOUT_MS = 30_000;
const MAX_EXEC_OUTPUT_BYTES = 4 * 1024 * 1024;

export type SshConnectConfig = {
  sessionId: string;
  profileId: string;
  label: string;
  host: string;
  port: number;
  username: string;
  authMethod: RemoteSshAuthMethod;
  password?: string;
  privateKeyPath?: string;
  privateKeyPassphrase?: string;
};

type LiveSession = {
  client: Client;
  info: RemoteSshSessionInfo;
  sftp: SFTPWrapper | null;
  sftpPending: Promise<SFTPWrapper> | null;
  closed: boolean;
};

type RemoteSshSessionChangeListener = (
  session: RemoteSshSessionInfo,
) => void;

/**
 * Turns ssh2's error into something a user can act on. Auth failures in
 * particular arrive as a bare "All configured authentication methods failed",
 * which reads like a bug rather than a wrong password.
 */
export function describeSshError(error: unknown): string {
  const source = error as { message?: string; level?: string; code?: string };
  const message = (source?.message ?? "").trim();
  const lower = message.toLowerCase();

  if (lower.includes("all configured authentication methods failed")) {
    return "The server rejected the credentials. Check the username, password, or key.";
  }
  if (lower.includes("cannot parse privatekey")) {
    return "The private key could not be read. Check the file format (OpenSSH) and the passphrase.";
  }
  if (lower.includes("timed out while waiting for handshake")) {
    return "The server did not answer in time. Check the host, port, and firewall.";
  }
  if (
    source?.code === "ENOTFOUND" ||
    lower.includes("getaddrinfo") ||
    lower.includes("enotfound")
  ) {
    return "Host not found. Check the address.";
  }
  if (source?.code === "ECONNREFUSED") {
    return "Connection refused. Check that SSH is running on that port.";
  }
  if (source?.code === "EHOSTUNREACH" || source?.code === "ENETUNREACH") {
    return "Host unreachable. Check the network route.";
  }
  if (lower.includes("keepalive") || lower.includes("not connected")) {
    return "The connection dropped. Reconnect to continue.";
  }
  return message || "SSH connection failed.";
}

function expandHome(input: string): string {
  const trimmed = input.trim();
  if (trimmed === "~") {
    return os.homedir();
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

function quoteRemotePath(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Resolve what a user typed into a concrete remote path. Pure, because the
 * caller is a text field: "", "~", "~/x" and absolute paths all mean different
 * things and a wrong guess opens the wrong directory.
 */
export function resolveRemotePath(homeDir: string, input: string): string {
  const home = homeDir.trim() || "/";
  const trimmed = input.trim();
  if (!trimmed || trimmed === "~") {
    return home;
  }
  if (trimmed.startsWith("~/")) {
    return `${home.replace(/\/+$/, "")}/${trimmed.slice(2)}`;
  }
  return trimmed;
}

/**
 * SSH connection options for a session. Pure so the auth decision (key vs
 * password, passphrase presence, port defaulting) is testable without a socket.
 */
export function buildSshConnectOptions(
  config: Pick<
    SshConnectConfig,
    | "host"
    | "port"
    | "username"
    | "authMethod"
    | "password"
    | "privateKeyPassphrase"
  >,
  privateKey?: Buffer,
): Parameters<Client["connect"]>[0] {
  const base = {
    host: config.host,
    port:
      Number.isInteger(config.port) && config.port > 0 && config.port <= 65_535
        ? config.port
        : 22,
    username: config.username,
    readyTimeout: CONNECT_TIMEOUT_MS,
    keepaliveInterval: 15_000,
    keepaliveCountMax: 4,
  };
  if (config.authMethod === "privateKey") {
    return {
      ...base,
      privateKey,
      ...(config.privateKeyPassphrase
        ? { passphrase: config.privateKeyPassphrase }
        : {}),
    };
  }
  // `tryKeyboard: false` on purpose: an unrequested keyboard-interactive
  // prompt can arrive as a hanging PAM challenge instead of an auth failure.
  return { ...base, password: config.password ?? "", tryKeyboard: false };
}

export class RemoteSshSessionManager {
  private readonly sessions = new Map<string, LiveSession>();
  private readonly sessionChangeListeners = new Set<RemoteSshSessionChangeListener>();

  onSessionChange(listener: RemoteSshSessionChangeListener): () => void {
    this.sessionChangeListeners.add(listener);
    return () => this.sessionChangeListeners.delete(listener);
  }

  private emitSessionChange(session: RemoteSshSessionInfo): void {
    for (const listener of this.sessionChangeListeners) {
      listener(session);
    }
  }

  listSessions(): RemoteSshSessionInfo[] {
    return [...this.sessions.values()].map((session) => session.info);
  }

  getSession(sessionId: string): RemoteSshSessionInfo | null {
    return this.sessions.get(sessionId)?.info ?? null;
  }

  private requireLive(sessionId: string): LiveSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error("This SSH connection is no longer open. Connect again.");
    }
    if (session.closed) {
      throw new Error("The SSH connection dropped. Reconnect to continue.");
    }
    return session;
  }

  async connect(config: SshConnectConfig): Promise<RemoteSshSessionInfo> {
    if (this.sessions.has(config.sessionId)) {
      return this.requireLive(config.sessionId).info;
    }

    let privateKey: Buffer | undefined;
    if (config.authMethod === "privateKey") {
      if (!config.privateKeyPath) {
        throw new Error("Private key path is required.");
      }
      const keyPath = expandHome(config.privateKeyPath);
      try {
        privateKey = await fs.readFile(keyPath);
      } catch {
        throw new Error(
          `The private key could not be read at ${keyPath}. Check the path and permissions.`,
        );
      }
    }

    const client = new Client();
    const info: RemoteSshSessionInfo = {
      sessionId: config.sessionId,
      profileId: config.profileId,
      label: config.label,
      host: config.host,
      port: config.port,
      username: config.username,
      state: "connecting",
      homeDir: null,
      connectedAt: new Date().toISOString(),
      lastError: null,
    };
    const live: LiveSession = {
      client,
      info,
      sftp: null,
      sftpPending: null,
      closed: false,
    };
    this.sessions.set(config.sessionId, live);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        live.closed = true;
        info.state = "error";
        info.lastError = describeSshError(error);
        this.sessions.delete(config.sessionId);
        this.emitSessionChange(info);
        reject(new Error(info.lastError));
      };

      client.on("ready", () => {
        if (settled) {
          return;
        }
        settled = true;
        info.state = "connected";
        this.emitSessionChange(info);
        resolve();
      });
      client.on("error", fail);
      client.on("close", () => {
        live.closed = true;
        live.sftp = null;
        live.sftpPending = null;
        if (info.state === "connected") {
          info.state = "closed";
          this.emitSessionChange(info);
        }
      });

      try {
        client.connect(
          buildSshConnectOptions(config, privateKey),
        );
      } catch (error) {
        fail(error);
      }
    });

    // Resolve $HOME once, so path handling never guesses.
    try {
      const result = await this.exec(config.sessionId, 'printf %s "$HOME"');
      const home = result.stdout.trim();
      if (home) {
        info.homeDir = home;
      }
    } catch {
      // Non-fatal: callers fall back to "/".
    }

    return info;
  }

  async disconnect(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }
    session.closed = true;
    session.info.state = "closed";
    session.sftp = null;
    session.sftpPending = null;
    this.sessions.delete(sessionId);
    this.emitSessionChange(session.info);
    try {
      session.client.end();
    } catch {
      try {
        session.client.destroy();
      } catch {
        // already gone
      }
    }
  }

  async disconnectAll(): Promise<void> {
    await Promise.all(
      [...this.sessions.keys()].map((sessionId) =>
        this.disconnect(sessionId).catch(() => undefined),
      ),
    );
  }

  async exec(sessionId: string, command: string): Promise<RemoteSshExecResult> {
    const session = this.requireLive(sessionId);
    const trimmed = command.trim();
    if (!trimmed) {
      throw new Error("A command is required.");
    }

    return new Promise<RemoteSshExecResult>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        reject(new Error("The remote command did not finish in time."));
      }, EXEC_TIMEOUT_MS);
      timer.unref?.();

      session.client.exec(trimmed, (error, channel) => {
        if (error) {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(new Error(describeSshError(error)));
          }
          return;
        }
        let stdout = "";
        let stderr = "";
        let truncated = false;
        const append = (current: string, chunk: Buffer): string => {
          if (current.length >= MAX_EXEC_OUTPUT_BYTES) {
            truncated = true;
            return current;
          }
          return current + chunk.toString("utf-8");
        };

        channel.on("data", (chunk: Buffer) => {
          stdout = append(stdout, chunk);
        });
        channel.stderr.on("data", (chunk: Buffer) => {
          stderr = append(stderr, chunk);
        });
        channel.on("close", (code: number | null) => {
          clearTimeout(timer);
          if (settled) {
            return;
          }
          settled = true;
          resolve({
            stdout: truncated
              ? `${stdout}\n… output truncated by MiraOS`
              : stdout,
            stderr,
            exitCode: typeof code === "number" ? code : null,
          });
        });
      });
    });
  }

  private async openSftp(session: LiveSession): Promise<SFTPWrapper> {
    if (session.sftp) {
      return session.sftp;
    }
    if (session.sftpPending) {
      return session.sftpPending;
    }
    session.sftpPending = new Promise<SFTPWrapper>((resolve, reject) => {
      session.client.sftp((error, sftp) => {
        session.sftpPending = null;
        if (error) {
          reject(new Error(describeSshError(error)));
          return;
        }
        session.sftp = sftp;
        // A dropped connection must not leave a stale handle behind.
        sftp.on("close", () => {
          session.sftp = null;
        });
        resolve(sftp);
      });
    });
    return session.sftpPending;
  }

  async listDirectory(
    sessionId: string,
    remotePath: string,
  ): Promise<RemoteSshDirectoryListing> {
    const session = this.requireLive(sessionId);
    const home = session.info.homeDir ?? "/";
    const target = resolveRemotePath(home, remotePath);

    const sftp = await this.openSftp(session);

    const rows = await new Promise<FileEntryWithStats[]>((resolve, reject) => {
      sftp.readdir(target, (error, list) => {
        if (error) {
          reject(
            new Error(
              `Could not open ${target}: ${describeSshError(error)}`,
            ),
          );
          return;
        }
        resolve(list);
      });
    });

    const entries: RemoteSshDirectoryEntry[] = rows
      .filter((row) => row.filename !== "." && row.filename !== "..")
      .map((row) => {
        const attrs = row.attrs;
        const modifiedSeconds =
          typeof attrs.mtime === "number" ? attrs.mtime : null;
        return {
          name: row.filename,
          path: `${target.replace(/\/+$/, "")}/${row.filename}`,
          isDirectory: row.attrs.isDirectory(),
          size: typeof attrs.size === "number" ? attrs.size : 0,
          modifiedAt:
            modifiedSeconds === null
              ? null
              : new Date(modifiedSeconds * 1000).toISOString(),
        };
      })
      .sort((left, right) => {
        if (left.isDirectory !== right.isDirectory) {
          return left.isDirectory ? -1 : 1;
        }
        return left.name.localeCompare(right.name);
      });

    const parentPath =
      target === "/" ? null : path.posix.dirname(target) || "/";

    return { path: target, parentPath, entries };
  }

  async exists(sessionId: string, remotePath: string): Promise<boolean> {
    const result = await this.exec(
      sessionId,
      `test -e ${quoteRemotePath(remotePath)} && echo yes || echo no`,
    );
    return result.stdout.trim() === "yes";
  }
}
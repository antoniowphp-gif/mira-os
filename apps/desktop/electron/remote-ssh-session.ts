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
  sftpUnavailable: boolean;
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
/**
 * fsutil-style parsing helper.
 *
 * `ls -la` output:
 *   drwxr-xr-x  4 user group  4096 Jan  1 12:00 name
 * `find -printf '%y|%p|%s|%T@'` output:
 *   d|/home/user/docs|4096|1735689600.0000000000
 *
 * Both are covered so the fallback works on busybox (where `ls` has no `--`)
 * and on hosts where `ls -la` is refused entirely.
 */
const SFTP_UNAVAILABLE_MESSAGE =
  "The SSH server refused the SFTP subsystem, so file browsing over SFTP is unavailable on this host. Ask the administrator to enable it in sshd_config (\"Subsystem sftp /usr/lib/openssh/sftp-server\"). Directory listing falls back to shell commands where the server allows them.";

/**
 * `ls -la` prints an unanchored, right-padded mtime ("Dec 13 11:58"). Matching
 * it as a unit lets us slice the name off the tail without counting columns,
 * which matters because owner/group can be numeric IDs (cPanel jailshells)
 * with collapsed padding.
 */
const LS_MTIME_TOKEN = /([A-Z][a-z]{2} +\d{1,2} +\d{2}:\d{2})\s/;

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
  if (
    lower.includes("establishing sftp session") ||
    /received exit code \d+/.test(lower)
  ) {
    return SFTP_UNAVAILABLE_MESSAGE;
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

/**
 * fsutil-style parsing helper.
 *
 * `ls -la` output:
 *   drwxr-xr-x  4 user group  4096 Jan  1 12:00 name
 * `find -printf '%y|%p|%s|%T@'` output:
 *   d|/home/user/docs|4096|1735689600.0000000000
 *
 * Both are covered so the fallback works on busybox (where `ls` has no `--`)
 * and on hosts where `ls -la` is refused entirely.
 */
export function parseLsOutput(
  output: string,
  target: string,
): RemoteSshDirectoryEntry[] {
  const base = target.replace(/\/+$/, "");
  const entries: RemoteSshDirectoryEntry[] = [];

  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("total ")) {
      continue;
    }

    if (line.includes("|")) {
      // stat: "%F|%s|%Y|%n" — e.g. "directory|4096|1765620000|/home/u/docs"
      // find: "%y|%p|%s|%T@" — e.g. "d|/home/u/docs|4096|1765620000.0"
      // Both carry type, size, mtime, path; only the column order differs, so
      // decide by whether the first field is a full "%F" word or a single
      // `%y` character.
      const fields = line.split("|");
      const looksLikeStat = fields.length >= 4 && fields[0].length > 1;
      const [typeField, sizeField, mtimeField, pathField] = looksLikeStat
        ? [fields[0], fields[1], fields[2], fields[3]]
        : [fields[0], fields[2], fields[3], fields[1]];
      const name = pathField?.split("/").pop();
      if (!typeField || !name || name === "." || name === "..") {
        continue;
      }
      const seconds = Number(mtimeField?.split(".")[0]);
      entries.push({
        name,
        path: `${base}/${name}`,
        isDirectory: /^d/.test(typeField),
        size: Number.isFinite(Number(sizeField)) ? Number(sizeField) : 0,
        modifiedAt: Number.isFinite(seconds)
          ? new Date(seconds * 1000).toISOString()
          : null,
      });
      continue;
    }

    // Skip the leading "total N" line and anything without a mode string.
    const match = /^([dlbcps-])([rwxst-]{9})\s/.exec(line);
    if (!match) {
      continue;
    }
    const mode = `${match[1]}${match[2]}`;
    // The regex only eats one whitespace, so the remainder can start with the
    // column padding (" 1   3469 ...") — otherwise the first split token is
    // an empty string and every field shifts left.
    const rest = line.slice(match[0].length).trimStart();
    // Anchor on the date instead of counting columns: owner and group may be
    // names, or numeric IDs that cPanel jailshells print with collapsed
    // padding. Everything after the mtime must be the (space-containing) name.
    if (!LS_MTIME_TOKEN.test(rest)) {
      continue;
    }
    const sizeToken = rest.split(/\s+/)[1];
    const matchedDate = LS_MTIME_TOKEN.exec(rest);
    if (!matchedDate) {
      continue;
    }
    const parsedTime = Date.parse(`${matchedDate[1]} UTC`);
    const size = Number(sizeToken);
    const name = rest.slice(matchedDate.index + matchedDate[0].length).trim();

    entries.push({
      name,
      path: `${base}/${name}`,
      isDirectory: mode.startsWith("d"),
      size: Number.isFinite(size) ? size : 0,
      modifiedAt: Number.isNaN(parsedTime)
        ? null
        : new Date(parsedTime).toISOString(),
    });
  }

  return entries.sort((left, right) => {
    if (left.isDirectory !== right.isDirectory) {
      return left.isDirectory ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });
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
      sftpUnavailable: false,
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
    session.sftpUnavailable = false;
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
    // A server that refused the subsystem once will refuse it again; failing
    // fast keeps the renderer from paying a round-trip per file operation.
    if (session.sftpUnavailable) {
      throw new Error(SFTP_UNAVAILABLE_MESSAGE);
    }
    if (session.sftpPending) {
      return session.sftpPending;
    }
    session.sftpPending = new Promise<SFTPWrapper>((resolve, reject) => {
      session.client.sftp((error, sftp) => {
        session.sftpPending = null;
        if (error) {
          session.sftpUnavailable = true;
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

    const sftp = await this.openSftpOrNull(session);
    const entries = sftp
      ? await this.listDirectoryViaSftp(sftp, target)
      : await this.listDirectoryViaShell(this, sessionId, target);

    const parentPath =
      target === "/" ? null : path.posix.dirname(target) || "/";

    return { path: target, parentPath, entries };
  }

  /**
   * SFTP is preferred (atomic, no parsing), but hosts that disable the
   * subsystem still let you browse through shell commands.
   */
  private async openSftpOrNull(
    session: LiveSession,
  ): Promise<SFTPWrapper | null> {
    try {
      return await this.openSftp(session);
    } catch {
      return null;
    }
  }

  private async listDirectoryViaSftp(
    sftp: SFTPWrapper,
    target: string,
  ): Promise<RemoteSshDirectoryEntry[]> {
    const rows = await new Promise<FileEntryWithStats[]>((resolve, reject) => {
      sftp.readdir(target, (error, list) => {
        if (error) {
          reject(
            new Error(`Could not open ${target}: ${describeSshError(error)}`),
          );
          return;
        }
        resolve(list);
      });
    });

    return rows
      .filter((row) => row.filename !== "." && row.filename !== "..")
      .map((row) => {
        const attrs = row.attrs;
        const modifiedSeconds =
          typeof attrs.mtime === "number" ? attrs.mtime : null;
        return {
          name: row.filename,
          path: `${target.replace(/\/+$/, "")}/${row.filename}`,
          isDirectory: attrs.isDirectory(),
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
  }

  /**
   * Fallback for servers without an `sftp` subsystem: `ls -la` gives us the
   * same fields, one entry per line. `find` covers the case where `ls` is only
   * a shell builtin with no flags.
   */
  private async listDirectoryViaShell(
    manager: RemoteSshSessionManager,
    sessionId: string,
    target: string,
  ): Promise<RemoteSshDirectoryEntry[]> {
    // `ls -la` parsing is a trap: owner/group can be numeric IDs (cPanel
    // jailshells) or names with spaces, and it omits the year. `stat` gives
    // exact fields, one per line, so no column guessing is involved.
    const script =
      `d=${quoteRemotePath(target)}; ` +
      `if stat -c '%F|%s|%Y|%n' -- $d/* $d/.[!.]* $d/..?* >/dev/null 2>&1; then ` +
      `stat -c '%F|%s|%Y|%n' -- $d/* $d/.[!.]* $d/..?* 2>/dev/null; ` +
      `elif stat -c '%F|%s|%Y|%n' $d/* $d/.[!.]* $d/..?* >/dev/null 2>&1; then ` +
      `stat -c '%F|%s|%Y|%n' $d/* $d/.[!.]* $d/..?* 2>/dev/null; ` +
      `else ` +
      `find $d -mindepth 1 -maxdepth 1 -printf '%y|%p|%s|%T@\\n' 2>/dev/null; ` +
      `fi`;
    const result = await manager.exec(sessionId, script);
    if (result.exitCode !== null && result.exitCode !== 0) {
      throw new Error(
        `Could not open ${target}: ${result.stderr.trim() || SFTP_UNAVAILABLE_MESSAGE}`,
      );
    }
    if (!result.stdout.trim()) {
      throw new Error(
        `Could not open ${target}: ${result.stderr.trim() || SFTP_UNAVAILABLE_MESSAGE}`,
      );
    }
    return parseLsOutput(result.stdout, target);
  }

  async exists(sessionId: string, remotePath: string): Promise<boolean> {
    const result = await this.exec(
      sessionId,
      `test -e ${quoteRemotePath(remotePath)} && echo yes || echo no`,
    );
    return result.stdout.trim() === "yes";
  }
}
/**
 * Remote agent server transport.
 *
 * Ports the zcode remote-server model onto MiraOS' RemoteTransport boundary:
 *  1. open one SSH connection (password/private key, retry + keepalive);
 *  2. deploy `miraos-remote-server.mjs` (+ `.version`) to `~/.miraos/server`
 *     over SFTP, skipping the upload when the content hash matches;
 *  3. launch it through SSH exec as a stdio JSON-lines RPC server
 *     (`node ~/.miraos/server/miraos-remote-server.mjs --stdio`);
 *  4. handshake (`miraos-remote-hello` / `miraos-remote-hello-ack`), then route
 *     every RemoteTransport operation (exec/read/write/stat/readdir) over that
 *     single channel instead of opening per-call exec/SFTP channels.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client, type ClientChannel } from "ssh2";

import type { RemoteTransport } from "./remote-tool-operations.js";
import type { RemoteWorkspaceTransport, SshTransportConfig } from "./remote-ssh-transport.js";
import {
  createRemoteAgentServerSource,
  REMOTE_AGENT_SERVER_PROTOCOL,
  REMOTE_AGENT_SERVER_VERSION,
} from "./remote-agent-server-script.js";

const CONNECT_TIMEOUT_MS =
  Number(process.env.HB_SSH_CONNECT_TIMEOUT_MS ?? "") || 45_000;
const CONNECT_ATTEMPTS = Math.max(
  1,
  Number(process.env.HB_SSH_CONNECT_RETRIES ?? "") || 2,
);
const CONNECT_RETRY_DELAY_MS = 750;
const HANDSHAKE_TIMEOUT_MS = 15_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
const REMOTE_SERVER_DIR_SEGMENT = ".miraos/server";
const REMOTE_SERVER_SCRIPT_NAME = "miraos-remote-server.mjs";
const REMOTE_SERVER_VERSION_FILE = ".version";
const STDERR_TAIL_LIMIT = 4096;
const NODE_DIST_BASE_URL = "https://nodejs.org/dist";
const FALLBACK_REMOTE_NODE_VERSION = "22.24.0";
const MIN_REMOTE_NODE_MAJOR = 18;
const REMOTE_NODE_INSTALL_DIR_NAME = "node";

export interface RemoteNodePlatform {
  platform: "linux" | "darwin";
  arch: "x64" | "arm64";
}

/**
 * Map `uname -s` / `uname -m` to the Node.js distribution platform tuple.
 * Unsupported hosts (Windows, 32-bit, other OSes) return null so callers fail
 * with an actionable message instead of guessing.
 */
export function resolveRemoteNodePlatform(
  unameS: string,
  unameM: string,
): RemoteNodePlatform | null {
  const osName = unameS.trim().toLowerCase();
  const archName = unameM.trim().toLowerCase();
  if (osName !== "linux" && osName !== "darwin") return null;
  if (archName === "x86_64" || archName === "amd64" || archName === "x64") {
    return { platform: osName, arch: "x64" };
  }
  if (archName === "aarch64" || archName === "arm64") {
    return { platform: osName, arch: "arm64" };
  }
  return null;
}

export function remoteNodeTarballName(version: string, platform: RemoteNodePlatform): string {
  return `node-v${version.replace(/^v/, "")}-${platform.platform}-${platform.arch}.tar.gz`;
}

export function parseNodeMajorVersion(versionOutput: string): number | null {
  const match = /^v?(\d+)\./.exec(versionOutput.trim());
  if (!match) return null;
  const major = Number(match[1]);
  return Number.isFinite(major) ? major : null;
}

async function resolveRemoteNodeVersion(): Promise<string> {
  const configured = process.env.MIRAOS_REMOTE_NODE_VERSION?.trim();
  if (configured) return configured.replace(/^v/, "");
  try {
    const response = await fetch(`${NODE_DIST_BASE_URL}/index.json`, {
      headers: { "user-agent": "MiraOS-Remote-Agent-Server/1.0" },
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) {
      const entries = (await response.json()) as Array<{ version?: string; lts?: string | boolean }>;
      const lts = entries.find(
        (entry) =>
          typeof entry.version === "string" && /^v22\./.test(entry.version) && entry.lts,
      );
      if (lts?.version) return lts.version.replace(/^v/, "");
    }
  } catch {
    // Offline or index unavailable: fall back to a pinned LTS release.
  }
  return FALLBACK_REMOTE_NODE_VERSION;
}

async function ensureLocalNodeArchive(version: string, tarballName: string): Promise<string> {
  const cacheRoot =
    process.env.MIRAOS_NODE_CACHE_DIR?.trim() ||
    path.join(os.tmpdir(), "miraos-node-cache");
  await mkdir(cacheRoot, { recursive: true });
  const target = path.join(cacheRoot, tarballName);
  try {
    const existing = await stat(target);
    if (existing.isFile() && existing.size > 0) return target;
  } catch {
    // missing: download below
  }
  const url = `${NODE_DIST_BASE_URL}/v${version}/${tarballName}`;
  const response = await fetch(url, {
    headers: { "user-agent": "MiraOS-Remote-Agent-Server/1.0" },
  });
  if (!response.ok) {
    throw new Error(
      `Failed to download Node.js v${version} (${tarballName}) for the remote host: HTTP ${response.status}.`,
    );
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const tempPath = `${target}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tempPath, bytes);
  await rename(tempPath, target);
  return target;
}

function quote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RemoteAgentServerHello {
  protocol: number;
  version: string;
  platform: string;
  arch: string;
  home: string;
  pid: number;
}

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  onData?: (chunk: Buffer) => void;
  timer?: NodeJS.Timeout;
  cleanupAbort?: () => void;
}

interface HandshakeWaiter {
  resolve: (hello: RemoteAgentServerHello) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class RemoteAgentTransport implements RemoteTransport, RemoteWorkspaceTransport {
  private client: Client | null = null;
  private channel: ClientChannel | null = null;
  private connecting: Promise<void> | null = null;
  private readonly pending = new Map<number, PendingRequest>();
  private nextRequestId = 1;
  private stdoutBuffer = "";
  private stderrTail = "";
  private handshakeWaiter: HandshakeWaiter | null = null;
  private channelClosed = true;
  private closedByClient = false;
  private serverDir = "";
  private scriptPath = "";
  private nodePath = "";

  constructor(private readonly config: SshTransportConfig) {}

  async connect(): Promise<void> {
    if (this.client && this.channel && !this.channelClosed) {
      return;
    }
    if (this.connecting) {
      return this.connecting;
    }
    this.connecting = this.connectInternal().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async connectInternal(): Promise<void> {
    this.closedByClient = false;
    await this.openSshConnection();
    try {
      await this.ensureRemoteServer();
      await this.launchRemoteServer();
    } catch (error) {
      await this.closeSshClient();
      throw error;
    }
  }

  private async openSshConnection(): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt += 1) {
      try {
        await this.openSshConnectionOnce();
        return;
      } catch (error) {
        lastError = error;
        if (attempt < CONNECT_ATTEMPTS) {
          await delay(CONNECT_RETRY_DELAY_MS);
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private openSshConnectionOnce(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const client = new Client();
      let settled = false;
      client.on("ready", () => {
        if (settled) {
          return;
        }
        settled = true;
        this.client = client;
        resolve();
      });
      client.on("error", (error: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        this.client = null;
        try {
          client.end();
        } catch {
          // best-effort
        }
        reject(error);
      });
      client.on("close", () => {
        if (this.client === client) {
          this.client = null;
          this.channel = null;
          this.channelClosed = true;
        }
      });
      client.connect({
        host: this.config.host,
        port: this.config.port,
        username: this.config.username,
        readyTimeout: CONNECT_TIMEOUT_MS,
        keepaliveInterval: 15_000,
        keepaliveCountMax: 4,
        ...(this.config.privateKey
          ? {
              privateKey: this.config.privateKey,
              ...(this.config.passphrase ? { passphrase: this.config.passphrase } : {}),
            }
          : { password: this.config.password ?? "", tryKeyboard: false }),
      });
    });
  }

  private async closeSshClient(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.channel = null;
    this.channelClosed = true;
    if (!client) {
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        client.once("close", () => resolve());
        client.end();
      } catch {
        resolve();
      }
    });
  }

  private execOverSsh(
    command: string,
  ): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
    return new Promise((resolve, reject) => {
      const client = this.client;
      if (!client) {
        reject(new Error("The SSH connection is not open."));
        return;
      }
      client.exec(command, (error, channel) => {
        if (error) {
          reject(error);
          return;
        }
        let stdout = "";
        let stderr = "";
        let settled = false;
        const finish = (exitCode: number | null) => {
          if (settled) {
            return;
          }
          settled = true;
          resolve({ stdout, stderr, exitCode });
        };
        channel.on("data", (chunk: Buffer) => {
          if (stdout.length < 65_536) stdout += chunk.toString("utf8");
        });
        channel.stderr.on("data", (chunk: Buffer) => {
          if (stderr.length < 8_192) stderr += chunk.toString("utf8");
        });
        channel.on("close", (code: number | null) => finish(typeof code === "number" ? code : null));
        channel.on("error", (channelError: Error) => {
          if (settled) return;
          settled = true;
          reject(channelError);
        });
      });
    });
  }

  private async runRemoteShell(command: string): Promise<string> {
    const result = await this.execOverSsh(command);
    if (result.exitCode !== 0) {
      const detail = result.stderr.trim() || result.stdout.trim();
      throw new Error(
        detail
          ? `Remote server setup command failed (${result.exitCode}): ${detail}`
          : `Remote server setup command failed (${result.exitCode}).`,
      );
    }
    return result.stdout;
  }

  private async uploadViaSftp(
    client: Client,
    remotePath: string,
    payload: Buffer,
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      client.sftp((error, sftp) => {
        if (error) {
          reject(error);
          return;
        }
        let settled = false;
        const finish = (uploadError?: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          try {
            sftp.end();
          } catch {
            // best-effort
          }
          if (uploadError) reject(uploadError);
          else resolve();
        };
        const stream = sftp.createWriteStream(remotePath);
        stream.on("error", (streamError: Error) => finish(streamError));
        stream.on("close", () => finish());
        stream.end(payload);
      });
    });
  }

  private async uploadRemoteFile(remotePath: string, content: string | Buffer): Promise<void> {
    const client = this.client;
    if (!client) {
      throw new Error("The SSH connection is not open.");
    }
    const payload = typeof content === "string" ? Buffer.from(content, "utf8") : content;
    try {
      await this.uploadViaSftp(client, remotePath, payload);
      return;
    } catch (sftpError) {
      // Hosts with the SFTP subsystem disabled still support exec. Small files
      // (the remote server script and its version marker) fit one base64 pipe.
      if (payload.byteLength <= 64 * 1024) {
        const base64 = payload.toString("base64");
        await this.runRemoteShell(
          `printf '%s' ${quote(base64)} | base64 -d > ${quote(remotePath)}`,
        );
        return;
      }
      throw sftpError;
    }
  }

  private async isUsableRemoteNode(nodePath: string): Promise<boolean> {
    const result = await this.execOverSsh(`${quote(nodePath)} --version 2>/dev/null || true`);
    const major = parseNodeMajorVersion(result.stdout);
    return major !== null && major >= MIN_REMOTE_NODE_MAJOR;
  }

  private async resolveRemoteNode(): Promise<string> {
    const pathResult = await this.execOverSsh(
      "command -v node 2>/dev/null || command -v nodejs 2>/dev/null || true",
    );
    const candidates = pathResult.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    for (const candidate of candidates) {
      if (await this.isUsableRemoteNode(candidate)) {
        return candidate;
      }
    }
    return await this.provisionRemoteNode();
  }

  /**
   * Deploy a Node.js binary into `~/.miraos/server/node` when the remote host
   * has no Node 18+ installed. Downloads the official nodejs.org tarball for
   * the detected platform/arch into a local cache, uploads it, and extracts it.
   */
  private async provisionRemoteNode(): Promise<string> {
    const managedDir = `${this.serverDir}/${REMOTE_NODE_INSTALL_DIR_NAME}`;
    const managedNodePath = `${managedDir}/bin/node`;
    if (await this.isUsableRemoteNode(managedNodePath)) {
      return managedNodePath;
    }
    const unameResult = await this.execOverSsh("uname -s; uname -m");
    const [osName = "", archName = ""] = unameResult.stdout
      .split(/\r?\n/)
      .map((line) => line.trim());
    const platform = resolveRemoteNodePlatform(osName, archName);
    if (!platform) {
      throw new Error(
        `The remote host has no Node.js 18+ in PATH and its platform (${osName} ${archName}) is not supported for automatic Node.js provisioning. Supported: Linux or macOS on x64/arm64.`,
      );
    }
    const version = await resolveRemoteNodeVersion();
    const tarballName = remoteNodeTarballName(version, platform);
    const localArchive = await ensureLocalNodeArchive(version, tarballName);
    const archiveBytes = await readFile(localArchive);
    await this.runRemoteShell(
      `rm -rf ${quote(managedDir)} && mkdir -p ${quote(managedDir)}`,
    );
    const remoteArchive = `${this.serverDir}/${tarballName}.new-${Date.now()}-${process.pid}`;
    try {
      await this.uploadRemoteFile(remoteArchive, archiveBytes);
      await this.runRemoteShell(
        `tar -xzf ${quote(remoteArchive)} -C ${quote(managedDir)} --strip-components=1`,
      );
    } finally {
      await this.execOverSsh(`rm -f ${quote(remoteArchive)}`).catch(() => undefined);
    }
    if (!(await this.isUsableRemoteNode(managedNodePath))) {
      throw new Error(
        "Node.js was deployed to ~/.miraos/server/node but the binary did not start with version 18+.",
      );
    }
    return managedNodePath;
  }

  private async ensureRemoteServer(): Promise<void> {
    const homeResult = await this.execOverSsh('printf %s "$HOME"');
    const home = homeResult.stdout.trim();
    if (!home) {
      throw new Error("Could not resolve the remote home directory over SSH.");
    }
    this.serverDir = `${home.replace(/\/+$/, "")}/${REMOTE_SERVER_DIR_SEGMENT}`;
    this.scriptPath = `${this.serverDir}/${REMOTE_SERVER_SCRIPT_NAME}`;
    this.nodePath = await this.resolveRemoteNode();

    const source = createRemoteAgentServerSource();
    const identity = `${REMOTE_AGENT_SERVER_VERSION}:${createHash("sha256")
      .update(source)
      .digest("hex")}`;
    const versionPath = `${this.serverDir}/${REMOTE_SERVER_VERSION_FILE}`;
    const versionResult = await this.execOverSsh(
      `cat ${quote(versionPath)} 2>/dev/null || true`,
    );
    if (versionResult.stdout.trim() === identity) {
      return;
    }

    await this.runRemoteShell(`mkdir -p ${quote(this.serverDir)}`);
    const suffix = `${Date.now()}-${process.pid}`;
    const tempScriptPath = `${this.scriptPath}.new-${suffix}`;
    const tempVersionPath = `${versionPath}.new-${suffix}`;
    try {
      await this.uploadRemoteFile(tempScriptPath, source);
      await this.uploadRemoteFile(tempVersionPath, identity);
      await this.runRemoteShell(
        `mv -f ${quote(tempScriptPath)} ${quote(this.scriptPath)} && mv -f ${quote(tempVersionPath)} ${quote(versionPath)}`,
      );
    } catch (error) {
      await this.execOverSsh(
        `rm -f ${quote(tempScriptPath)} ${quote(tempVersionPath)}`,
      ).catch(() => undefined);
      throw error;
    }
  }

  private async launchRemoteServer(): Promise<void> {
    const client = this.client;
    if (!client) {
      throw new Error("The SSH connection is not open.");
    }
    const channel = await new Promise<ClientChannel>((resolve, reject) => {
      client.exec(
        `exec ${quote(this.nodePath)} ${quote(this.scriptPath)} --stdio`,
        (error, opened) => (error ? reject(error) : resolve(opened)),
      );
    });
    this.channel = channel;
    this.channelClosed = false;
    this.stdoutBuffer = "";
    this.stderrTail = "";

    const hello = await new Promise<RemoteAgentServerHello>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.handshakeWaiter = null;
        reject(
          new Error(
            this.stderrTail.trim()
              ? `Remote server handshake timed out: ${this.stderrTail.trim()}`
              : "Remote server handshake timed out.",
          ),
        );
      }, HANDSHAKE_TIMEOUT_MS);
      timer.unref?.();
      this.handshakeWaiter = { resolve, reject, timer };
      channel.on("data", (chunk: Buffer) => this.handleServerStdout(chunk));
      channel.stderr.on("data", (chunk: Buffer) => {
        this.stderrTail = (this.stderrTail + chunk.toString("utf8")).slice(-STDERR_TAIL_LIMIT);
      });
      channel.on("close", (code: number | null) => this.handleChannelClosed(code));
      channel.on("error", (error: Error) => this.handleChannelClosed(null, error));
    });

    if (hello.protocol !== REMOTE_AGENT_SERVER_PROTOCOL) {
      throw new Error(
        `Remote server protocol mismatch: expected ${REMOTE_AGENT_SERVER_PROTOCOL}, got ${hello.protocol}.`,
      );
    }
    channel.stdin.write(
      `${JSON.stringify({
        type: "miraos-remote-hello-ack",
        protocol: REMOTE_AGENT_SERVER_PROTOCOL,
      })}\n`,
    );
  }

  private handleServerStdout(chunk: Buffer): void {
    this.stdoutBuffer += chunk.toString("utf8");
    while (true) {
      const newline = this.stdoutBuffer.indexOf("\n");
      if (newline < 0) break;
      const line = this.stdoutBuffer.slice(0, newline).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      if (!line) continue;
      this.handleServerLine(line);
    }
  }

  private handleServerLine(line: string): void {
    if (!line.startsWith("{")) return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!message || typeof message !== "object") return;

    if (message.type === "miraos-remote-hello" && this.handshakeWaiter) {
      const waiter = this.handshakeWaiter;
      this.handshakeWaiter = null;
      clearTimeout(waiter.timer);
      waiter.resolve({
        protocol: Number(message.protocol),
        version: String(message.version ?? ""),
        platform: String(message.platform ?? ""),
        arch: String(message.arch ?? ""),
        home: String(message.home ?? ""),
        pid: Number(message.pid ?? 0),
      });
      return;
    }

    if (message.type === "miraos-remote-event") {
      if (message.event !== "exec-data") return;
      const pending = this.pending.get(Number(message.requestId));
      const data = typeof message.dataBase64 === "string"
        ? Buffer.from(message.dataBase64, "base64")
        : Buffer.alloc(0);
      if (pending?.onData && data.length > 0) pending.onData(data);
      return;
    }

    if (message.type === "miraos-remote-response") {
      const pending = this.pending.get(Number(message.id));
      if (!pending) return;
      if (message.ok === true) {
        pending.resolve(message.result);
      } else {
        const errorInfo =
          message.error && typeof message.error === "object"
            ? (message.error as { message?: unknown; code?: unknown })
            : null;
        const error = new Error(
          typeof errorInfo?.message === "string" && errorInfo.message.length > 0
            ? errorInfo.message
            : "Remote server request failed.",
        ) as Error & { code?: string };
        if (typeof errorInfo?.code === "string") error.code = errorInfo.code;
        pending.reject(error);
      }
    }
  }

  private handleChannelClosed(code: number | null, reason?: Error): void {
    if (this.channelClosed) return;
    this.channelClosed = true;
    this.channel = null;
    const detail = this.stderrTail.trim();
    const message = reason?.message
      ? reason.message
      : detail
        ? `Remote server channel closed${code !== null ? ` (${code})` : ""}: ${detail}`
        : `Remote server channel closed${code !== null ? ` (${code})` : ""} unexpectedly.`;

    if (this.handshakeWaiter) {
      const waiter = this.handshakeWaiter;
      this.handshakeWaiter = null;
      clearTimeout(waiter.timer);
      waiter.reject(new Error(message));
    }
    for (const entry of [...this.pending.values()]) {
      entry.reject(new Error("The remote connection dropped."));
    }
    this.pending.clear();
    if (!this.closedByClient) {
      const client = this.client;
      this.client = null;
      if (client) {
        try {
          client.end();
        } catch {
          // best-effort
        }
      }
    }
  }

  private sendCancel(id: number): void {
    try {
      this.channel?.stdin.write(
        `${JSON.stringify({ type: "miraos-remote-cancel", id })}\n`,
      );
    } catch {
      // channel already gone
    }
  }

  private request<T>(
    method: string,
    params: Record<string, unknown>,
    options: {
      timeoutMs?: number;
      signal?: AbortSignal;
      onData?: (chunk: Buffer) => void;
    } = {},
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const channel = this.channel;
      if (!channel || this.channelClosed) {
        reject(new Error("The SSH connection is not open."));
        return;
      }
      const id = this.nextRequestId;
      this.nextRequestId += 1;

      let settled = false;
      const finish = (error: Error | null, result?: unknown) => {
        if (settled) return;
        settled = true;
        const entry = this.pending.get(id);
        if (entry) {
          if (entry.timer) clearTimeout(entry.timer);
          entry.cleanupAbort?.();
          this.pending.delete(id);
        }
        if (error) reject(error);
        else resolve(result as T);
      };

      const entry: PendingRequest = {
        resolve: (value) => finish(null, value),
        reject: (error) => finish(error),
        ...(options.onData ? { onData: options.onData } : {}),
      };

      if (options.signal) {
        if (options.signal.aborted) {
          finish(new Error("The remote command was cancelled."));
          return;
        }
        const onAbort = () => {
          this.sendCancel(id);
          finish(new Error("The remote command was cancelled."));
        };
        options.signal.addEventListener("abort", onAbort, { once: true });
        entry.cleanupAbort = () => options.signal?.removeEventListener("abort", onAbort);
      }

      if (options.timeoutMs && options.timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.sendCancel(id);
          finish(new Error(`The remote command exceeded ${options.timeoutMs}ms.`));
        }, options.timeoutMs);
        entry.timer.unref?.();
      }

      this.pending.set(id, entry);
      try {
        channel.stdin.write(
          `${JSON.stringify({
            type: "miraos-remote-request",
            id,
            method,
            params,
          })}\n`,
        );
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  async exec(
    command: string,
    options: {
      cwd?: string;
      timeout?: number;
      signal?: AbortSignal;
      onData?: (chunk: Buffer) => void;
    } = {},
  ): Promise<{ exitCode: number | null }> {
    const timeoutMs =
      options.timeout ?? this.config.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    const result = await this.request<{ exitCode: number | null }>(
      "exec",
      {
        command,
        ...(options.cwd ? { cwd: options.cwd } : {}),
      },
      {
        timeoutMs,
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.onData ? { onData: options.onData } : {}),
      },
    );
    return { exitCode: typeof result.exitCode === "number" ? result.exitCode : null };
  }

  async readFile(absolutePath: string): Promise<Buffer> {
    const result = await this.request<{ dataBase64: string }>("readFile", {
      path: absolutePath,
    });
    return Buffer.from(result.dataBase64, "base64");
  }

  async writeFile(absolutePath: string, content: string | Buffer): Promise<void> {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    await this.request("writeFile", {
      path: absolutePath,
      dataBase64: bytes.toString("base64"),
    });
  }

  async ensureDirectory(dir: string): Promise<void> {
    await this.request("ensureDirectory", { path: dir });
  }

  async statType(absolutePath: string): Promise<"file" | "directory" | "missing"> {
    const result = await this.request<{ kind: "file" | "directory" | "missing" }>(
      "statType",
      { path: absolutePath },
    );
    return result.kind;
  }

  async readdir(absolutePath: string): Promise<string[]> {
    const result = await this.request<{ entries: string[] }>("readdir", {
      path: absolutePath,
    });
    return result.entries;
  }

  async close(): Promise<void> {
    this.closedByClient = true;
    this.channelClosed = true;
    for (const entry of [...this.pending.values()]) {
      entry.reject(new Error("The remote connection dropped."));
    }
    this.pending.clear();
    const channel = this.channel;
    this.channel = null;
    if (channel) {
      try {
        channel.stdin.write(`${JSON.stringify({ type: "miraos-remote-shutdown" })}\n`);
      } catch {
        // best-effort
      }
      try {
        channel.end();
      } catch {
        // best-effort
      }
    }
    await this.closeSshClient();
  }
}

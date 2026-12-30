/**
 * SSH-backed implementation of `RemoteTransport`.
 *
 * The harness runs inside the embedded runtime, so this opens its own `ssh2`
 * connection rather than sharing the desktop's — the two processes are separate
 * and the runtime must not depend on renderer/main state to execute work.
 *
 * Credentials arrive through the runtime config document's `remote_ssh` block,
 * written by the desktop when a session is bound to a remote workspace.
 */

import { Client, type SFTPWrapper } from "ssh2";

import type { RemoteWorkspaceTransport } from "./remote-tool-operations.js";

export interface SshTransportConfig {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: Buffer | string;
  passphrase?: string;
  /** Hard ceiling on one command, matching the local executor's spirit. */
  commandTimeoutMs?: number;
}

/**
 * Transport contract shared by the legacy per-call SSH transport and the
 * remote-agent-server transport (`~/.miraos/server` over stdio RPC on SSH).
 */
export interface RemoteWorkspaceTransport extends RemoteTransport {
  connect(): Promise<void>;
  close(): Promise<void>;
  statType(absolutePath: string): Promise<"file" | "directory" | "missing">;
}

const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
/**
 * Ready (handshake) ceiling per attempt. A remote host on a slow / high-latency
 * link can exceed the old 20s and fail the entire run with ssh2's
 * "Timed out while waiting for handshake" (surfaced as a failed turn). 45s
 * tolerates that while still bounding a genuinely dead host. Override with
 * HB_SSH_CONNECT_TIMEOUT_MS.
 */
const CONNECT_TIMEOUT_MS =
  Number(process.env.HB_SSH_CONNECT_TIMEOUT_MS ?? "") || 45_000;
/**
 * Total handshake attempts before giving up. One retry absorbs a transient
 * network hiccup without masking a persistently unreachable host. Override with
 * HB_SSH_CONNECT_RETRIES.
 */
const CONNECT_ATTEMPTS = Math.max(
  1,
  Number(process.env.HB_SSH_CONNECT_RETRIES ?? "") || 2,
);
const CONNECT_RETRY_DELAY_MS = 750;

function quote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export class SshRemoteTransport implements RemoteWorkspaceTransport {
  private client: Client | null = null;
  private sftp: SFTPWrapper | null = null;
  private connecting: Promise<void> | null = null;

  constructor(private readonly config: SshTransportConfig) {}

  async connect(): Promise<void> {
    if (this.client) {
      return;
    }
    if (this.connecting) {
      return this.connecting;
    }
    this.connecting = this.connectWithRetry().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  /**
   * Open the connection, retrying a transient handshake failure. A single
   * dropped packet or a momentarily slow auth exchange used to fail the whole
   * run; one bounded retry rides that out. A genuinely unreachable host still
   * surfaces the last error after CONNECT_ATTEMPTS tries.
   */
  private async connectWithRetry(): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt += 1) {
      try {
        await this.connectOnce();
        return;
      } catch (error) {
        lastError = error;
        if (attempt < CONNECT_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, CONNECT_RETRY_DELAY_MS),
          );
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private connectOnce(): Promise<void> {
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
        // Free the half-open socket so the next attempt starts clean.
        try {
          client.end();
        } catch {
          // best-effort
        }
        reject(error);
      });
      client.on("close", () => {
        // A dropped link must not leave a socket we believe is usable.
        this.client = null;
        this.sftp = null;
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
              ...(this.config.passphrase
                ? { passphrase: this.config.passphrase }
                : {}),
            }
          : { password: this.config.password ?? "", tryKeyboard: false }),
      });
    });
  }

  private async requireClient(): Promise<Client> {
    if (!this.client) {
      await this.connect();
    }
    if (!this.client) {
      throw new Error("The SSH connection is not open.");
    }
    return this.client;
  }

  private async requireSftp(): Promise<SFTPWrapper> {
    if (this.sftp) {
      return this.sftp;
    }
    const client = await this.requireClient();
    this.sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
      client.sftp((error, sftp) => (error ? reject(error) : resolve(sftp)));
    });
    return this.sftp;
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
    const client = await this.requireClient();
    const timeoutMs = options.timeout ?? this.config.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;

    return new Promise<{ exitCode: number | null }>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        reject(new Error(`The remote command exceeded ${timeoutMs}ms.`));
      }, timeoutMs);
      timer.unref?.();

      const onAbort = () => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(new Error("The remote command was cancelled."));
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });

      // Run through a login shell with the cwd applied, so a project-local
      // toolchain (nvm, asdf, .envrc) resolves the way it would interactively.
      const wrapped = options.cwd
        ? `cd ${quote(options.cwd)} && ${command}`
        : command;
      const invocation = `bash -lc ${quote(wrapped)}`;

      client.exec(invocation, (error, channel) => {
        if (error) {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", onAbort);
          if (!settled) {
            settled = true;
            reject(error);
          }
          return;
        }
        channel.on("data", (chunk: Buffer) => options.onData?.(chunk));
        // stderr is surfaced as data too: a failing remote tool writes there,
        // and pi's tools report it as command output.
        channel.stderr.on("data", (chunk: Buffer) => options.onData?.(chunk));
        channel.on("close", (code: number | null) => {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", onAbort);
          if (settled) {
            return;
          }
          settled = true;
          resolve({ exitCode: typeof code === "number" ? code : null });
        });
      });
    });
  }

  async readFile(absolutePath: string): Promise<Buffer> {
    const sftp = await this.requireSftp();
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const stream = sftp.createReadStream(absolutePath);
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("error", reject);
      stream.on("end", resolve);
    });
    return Buffer.concat(chunks);
  }

  async writeFile(absolutePath: string, content: string | Buffer): Promise<void> {
    const sftp = await this.requireSftp();
    await new Promise<void>((resolve, reject) => {
      const stream = sftp.createWriteStream(absolutePath);
      stream.on("error", reject);
      stream.on("close", resolve);
      stream.end(content);
    });
  }

  async ensureDirectory(dir: string): Promise<void> {
    // `mkdir -p` on the host is cheaper and more reliable than recursing over
    // SFTP, and it matches the POSIX semantics the tools expect.
    const result = await this.exec(`mkdir -p ${quote(dir)}`);
    if (result.exitCode !== 0) {
      throw new Error(`Could not create directory ${dir} on the host.`);
    }
  }

  async statType(absolutePath: string): Promise<"file" | "directory" | "missing"> {
    const sftp = await this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.stat(absolutePath, (error, stats) => {
        if (error) {
          const code = (error as { code?: number }).code;
          // SSH_FX_NO_SUCH_FILE
          if (code === 2) {
            resolve("missing");
            return;
          }
          reject(error);
          return;
        }
        resolve(stats.isDirectory() ? "directory" : "file");
      });
    });
  }

  async readdir(absolutePath: string): Promise<string[]> {
    const sftp = await this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.readdir(absolutePath, (error, list) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(
          list
            .map((entry) => entry.filename)
            .filter((name) => name !== "." && name !== ".."),
        );
      });
    });
  }

  async close(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.sftp = null;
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
}

export async function preflightRemoteWorkspace(
  transport: Pick<RemoteWorkspaceTransport, "connect" | "statType" | "close">,
  remotePath: string,
): Promise<void> {
  try {
    await transport.connect();
    const type = await transport.statType(remotePath);
    if (type !== "directory") {
      throw new Error(
        `The SSH workspace path "${remotePath}" does not exist or is not a directory.`,
      );
    }
  } catch (error) {
    await transport.close();
    throw error;
  }
}
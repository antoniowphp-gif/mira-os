/**
 * Rust SSH/SFTP sidecar transport.
 *
 * The sidecar (`runtime/remote-ssh-rs`) speaks newline-delimited JSON-RPC over
 * stdio and implements the same `RemoteWorkspaceTransport` contract as the
 * historical ssh2 transport. It is opt-in behind `MIRAOS_REMOTE_TRANSPORT=rust`
 * so the default path stays unchanged until the sidecar has broad test
 * coverage in the field.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface, type Interface } from "node:readline";

import type { SshTransportConfig } from "./remote-ssh-transport.js";
import type { RemoteWorkspaceTransport } from "./remote-tool-operations.js";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onData?: (chunk: Buffer) => void;
}

interface SidecarResponse {
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string };
}

interface ExecDataNotification {
  method?: string;
  params?: { request_id?: number | string; data_base64?: string };
}

const CONNECT_TIMEOUT_MS_DEFAULT = 45_000;

export interface RustRemoteTransportOptions {
  /** Extra arguments before the binary; mainly for tests using a fake script. */
  binaryArgs?: string[];
  /** Override for tests/logging; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
}

export class RustRemoteTransport implements RemoteWorkspaceTransport {
  private child: ChildProcessWithoutNullStreams | null = null;
  private lineReader: Interface | null = null;
  private connected = false;
  private closing = false;
  private connecting: Promise<void> | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly stdErrTail: string[] = [];

  constructor(
    private readonly config: SshTransportConfig,
    private readonly binaryPath: string,
    private readonly options: RustRemoteTransportOptions = {},
  ) {}

  async connect(): Promise<void> {
    if (this.connected && this.child) {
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
    if (!this.binaryPath) {
      throw new Error("The Rust remote transport binary path is empty.");
    }
    const env = this.options.env ?? process.env;
    const child = spawn(this.binaryPath, this.options.binaryArgs ?? [], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env,
    });
    this.child = child;
    this.closing = false;
    this.connected = false;
    this.stdErrTail.length = 0;

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        this.stdErrTail.push(trimmed);
        if (this.stdErrTail.length > 20) this.stdErrTail.shift();
      }
    });

    const lineReader = createInterface({ input: child.stdout });
    this.lineReader = lineReader;
    lineReader.on("line", (line) => this.handleLine(line));

    child.once("error", (error) => {
      this.failAll(new Error(`Rust remote transport failed to start: ${error.message}`));
    });
    child.once("exit", (code, signal) => {
      if (this.closing) return;
      const tail = this.stdErrTail.join(" | ");
      const suffix = tail ? ` (${tail})` : "";
      this.failAll(
        new Error(
          `Rust remote transport exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"})${suffix}`,
        ),
      );
      this.resetProcessState();
    });

    try {
      await this.sendRequest(
        "connect",
        {
          host: this.config.host,
          port: this.config.port,
          username: this.config.username,
          ...(this.config.password !== undefined
            ? { password: this.config.password }
            : {}),
          ...(this.config.privateKey !== undefined
            ? {
                private_key:
                  typeof this.config.privateKey === "string"
                    ? this.config.privateKey
                    : this.config.privateKey.toString("utf8"),
              }
            : {}),
          ...(this.config.passphrase !== undefined
            ? { passphrase: this.config.passphrase }
            : {}),
          ...(this.config.commandTimeoutMs !== undefined
            ? { command_timeout_ms: this.config.commandTimeoutMs }
            : {}),
        },
        { timeoutMs: CONNECT_TIMEOUT_MS_DEFAULT * 2 },
      );
      this.connected = true;
    } catch (error) {
      this.stopChild();
      throw error;
    }
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: SidecarResponse & ExecDataNotification;
    try {
      parsed = JSON.parse(trimmed) as SidecarResponse & ExecDataNotification;
    } catch {
      return;
    }

    if (parsed.method === "exec_data") {
      const requestId = Number(parsed.params?.request_id);
      if (!Number.isFinite(requestId)) return;
      const pending = this.pending.get(requestId);
      const data = parsed.params?.data_base64;
      if (pending?.onData && typeof data === "string" && data.length > 0) {
        pending.onData(Buffer.from(data, "base64"));
      }
      return;
    }

    if (parsed.id === undefined || parsed.id === null) return;
    const requestId = Number(parsed.id);
    if (!Number.isFinite(requestId)) return;
    const pending = this.pending.get(requestId);
    if (!pending) return;
    this.pending.delete(requestId);
    if (parsed.error) {
      pending.reject(
        new Error(
          typeof parsed.error.message === "string" && parsed.error.message.length > 0
            ? parsed.error.message
            : "Rust remote transport error",
        ),
      );
      return;
    }
    pending.resolve(parsed.result);
  }

  private failAll(error: Error): void {
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const request of pending) request.reject(error);
  }

  private resetProcessState(): void {
    this.connected = false;
    this.lineReader?.close();
    this.lineReader = null;
    this.child = null;
  }

  private stopChild(): void {
    this.closing = true;
    const child = this.child;
    this.resetProcessState();
    if (!child) return;
    try {
      child.stdin.end();
    } catch {
      // ignore
    }
    try {
      child.kill();
    } catch {
      // ignore
    }
  }

  private sendNotification(method: string, params: Record<string, unknown>): void {
    const child = this.child;
    if (!child || child.stdin.destroyed) return;
    try {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
    } catch {
      // best effort — the request's own rejection path reports the failure
    }
  }

  private sendRequest<T>(
    method: string,
    params: Record<string, unknown>,
    options: { onData?: (chunk: Buffer) => void; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T> {
    const child = this.child;
    if (!child || child.stdin.destroyed) {
      return Promise.reject(new Error("The SSH connection is not open."));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (settled) return false;
        settled = true;
        this.pending.delete(id);
        options.signal?.removeEventListener("abort", onAbort);
        if (timer) clearTimeout(timer);
        return true;
      };
      const finishResolve = (value: unknown) => {
        if (!cleanup()) return;
        resolve(value as T);
      };
      const finishReject = (error: Error) => {
        if (!cleanup()) return;
        reject(error);
      };
      const onAbort = () => {
        if (settled) return;
        this.sendNotification("cancel", { request_id: id });
        finishReject(new Error("The remote command was cancelled."));
      };

      if (options.signal) {
        if (options.signal.aborted) {
          onAbort();
          return;
        }
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
      if (options.timeoutMs !== undefined) {
        timer = setTimeout(() => {
          this.sendNotification("cancel", { request_id: id });
          finishReject(
            new Error(`The remote request exceeded ${options.timeoutMs}ms.`),
          );
        }, options.timeoutMs);
        timer.unref?.();
      }

      this.pending.set(id, {
        resolve: finishResolve,
        reject: finishReject,
        onData: options.onData,
      });

      const line = `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
      child.stdin.write(line, (error) => {
        if (error) finishReject(error);
      });
    });
  }

  private async ensureConnected(): Promise<void> {
    if (!this.connected || !this.child) {
      await this.connect();
    }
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
    await this.ensureConnected();
    const result = await this.sendRequest<{ exit_code?: number | null }>(
      "exec",
      {
        command,
        ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
        ...(options.timeout !== undefined ? { timeout_ms: options.timeout } : {}),
      },
      { onData: options.onData, signal: options.signal },
    );
    return {
      exitCode:
        typeof result?.exit_code === "number" ? result.exit_code : null,
    };
  }

  async readFile(absolutePath: string): Promise<Buffer> {
    await this.ensureConnected();
    const result = await this.sendRequest<{ data_base64?: string }>("read_file", {
      path: absolutePath,
    });
    if (typeof result?.data_base64 !== "string") {
      throw new Error(`Rust remote transport returned no data for ${absolutePath}.`);
    }
    return Buffer.from(result.data_base64, "base64");
  }

  async writeFile(absolutePath: string, content: string | Buffer): Promise<void> {
    await this.ensureConnected();
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    await this.sendRequest("write_file", {
      path: absolutePath,
      data_base64: buffer.toString("base64"),
    });
  }

  async ensureDirectory(dir: string): Promise<void> {
    await this.ensureConnected();
    await this.sendRequest("ensure_directory", { path: dir });
  }

  async statType(
    absolutePath: string,
  ): Promise<"file" | "directory" | "missing"> {
    await this.ensureConnected();
    const result = await this.sendRequest<string>("stat_type", {
      path: absolutePath,
    });
    if (result === "file" || result === "directory" || result === "missing") {
      return result;
    }
    throw new Error(`Rust remote transport returned invalid stat type for ${absolutePath}.`);
  }

  async readdir(absolutePath: string): Promise<string[]> {
    await this.ensureConnected();
    const result = await this.sendRequest<{ entries?: string[] }>("readdir", {
      path: absolutePath,
    });
    if (!Array.isArray(result?.entries)) {
      throw new Error(`Rust remote transport returned invalid directory list for ${absolutePath}.`);
    }
    return result.entries.filter((entry): entry is string => typeof entry === "string");
  }

  async close(): Promise<void> {
    const child = this.child;
    if (!child) {
      this.connected = false;
      return;
    }
    this.closing = true;
    if (this.connected) {
      try {
        await this.sendRequest("close", {}, { timeoutMs: 2_000 });
      } catch {
        // best effort
      }
    }
    this.failAll(new Error("The SSH connection is closed."));
    this.connected = false;
    this.lineReader?.close();
    this.lineReader = null;
    this.child = null;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
        finish();
      }, 1_000);
      child.once("exit", finish);
      try {
        child.stdin.end();
      } catch {
        // ignore
      }
      try {
        child.kill();
      } catch {
        // ignore
      }
    });
    this.closing = false;
  }
}

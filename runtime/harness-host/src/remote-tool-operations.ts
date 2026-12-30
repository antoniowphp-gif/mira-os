/**
 * Remote tool operations for the pi harness.
 *
 * pi's coding tools (bash, read, write, edit, grep, find, ls) each accept an
 * `operations` object whose methods are plain I/O primitives. By supplying
 * operations backed by an SSH session, the SAME tools run against the remote
 * host: `agentCwd` is a path on the server, `bash` executes there, and file
 * tools read/write there. This is what makes a remote workspace real rather
 * than a UI veneer — nothing here fakes an answer locally.
 *
 * The transport is deliberately narrow: one `exec` and one `sftp` channel pair
 * per session (see the transport interface below). Everything else is composed
 * from those two, so adding a tool never means adding a new wire protocol.
 */

import type {
  BashOperations,
  EditOperations,
  FindOperations,
  GrepOperations,
  LsOperations,
  ReadOperations,
  WriteOperations,
} from "@earendil-works/pi-coding-agent";
import path from "node:path";

/**
 * The two primitives every remote operation builds on.
 *
 * `exec` runs a shell command on the host; `readFile`/`writeFile` move bytes.
 * Implementations are supplied by whoever owns the SSH connection, keeping this
 * module free of transport details (and unit-testable with a fake).
 */
export interface RemoteTransport {
  /** Run a command, streaming output chunks as they arrive. */
  exec(
    command: string,
    options: {
      cwd?: string;
      timeout?: number;
      signal?: AbortSignal;
      onData?: (chunk: Buffer) => void;
    },
  ): Promise<{ exitCode: number | null }>;
  readFile(absolutePath: string): Promise<Buffer>;
  writeFile(absolutePath: string, content: string | Buffer): Promise<void>;
  /** mkdir -p */
  ensureDirectory(dir: string): Promise<void>;
  /** Resolve a path's type without downloading it. */
  statType(absolutePath: string): Promise<"file" | "directory" | "missing">;
  readdir(absolutePath: string): Promise<string[]>;
}

/**
 * A live remote workspace connection. Both the historical ssh2 transport and
 * the Rust sidecar implement this same surface, so the harness can switch
 * between them behind a feature flag without touching any tool code.
 */
export interface RemoteWorkspaceTransport extends RemoteTransport {
  connect(): Promise<void>;
  close(): Promise<void>;
}

/** POSIX single-quote escaping — safe for paths with spaces, quotes, `$`. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Everything in these operations takes an ABSOLUTE remote path (pi passes the
 * resolved path). We still guard against a relative path slipping through: a
 * relative one would resolve against the runtime's local cwd, silently reading
 * the wrong machine.
 */
export function remoteAbsolutePath(absolutePath: string): string {
  if (absolutePath.startsWith("/")) {
    return absolutePath;
  }
  const windowsAbsolutePath = /^[A-Za-z]:[\\/](.*)$/.exec(absolutePath);
  if (windowsAbsolutePath) {
    return `/${(windowsAbsolutePath[1] ?? "").replace(/\\/g, "/")}`;
  }
  throw new Error(
    `Remote path must be absolute (got "${absolutePath}"). A relative path would resolve on the local machine, not the host.`,
  );
}

/**
 * Image MIME for a remote path, or null when it is not an image.
 *
 * Extension-based on purpose: it costs no round-trip, and the caller reads the
 * bytes immediately anyway — a wrong guess would only pick a decoder, and the
 * pi `read` tool already refuses unsupported types.
 */
function imageMimeTypeForPath(absolutePath: string): string | null {
  const lower = absolutePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

function toolAbsolutePath(cwd: string, relativePath: string): string {
  return /^[A-Za-z]:[\\/]/.test(cwd)
    ? path.win32.resolve(cwd, relativePath)
    : path.posix.resolve(cwd, relativePath);
}

function isBinary(buffer: Buffer): boolean {
  // A NUL byte in the first 8 KiB is the same heuristic git and grep use.
  const sample = buffer.subarray(0, 8192);
  return sample.includes(0);
}

export function createRemoteBashOperations(
  transport: RemoteTransport,
): BashOperations {
  return {
    async exec(command, cwd, options) {
      const result = await transport.exec(command, {
        ...(cwd ? { cwd: remoteAbsolutePath(cwd) } : {}),
        timeout: options.timeout,
        signal: options.signal,
        onData: options.onData,
      });
      return { exitCode: result.exitCode };
    },
  };
}

export function createRemoteReadOperations(
  transport: RemoteTransport,
): ReadOperations {
  return {
    async readFile(absolutePath) {
      return transport.readFile(remoteAbsolutePath(absolutePath));
    },
    async access(absolutePath) {
      const target = remoteAbsolutePath(absolutePath);
      const kind = await transport.statType(target);
      if (kind === "missing") {
        throw new Error(`ENOENT: no such file or directory, access '${target}'`);
      }
    },
    // The pi `read` tool branches on this: a non-null MIME means "serve these
    // bytes inline as an image". Returning undefined made every remote image
    // fall through to the text path, so an SSH agent could not see a screenshot
    // the browser had just written on the host. Resolve it from the extension —
    // the bytes themselves are read over SFTP right after.
    async detectImageMimeType(absolutePath) {
      return imageMimeTypeForPath(remoteAbsolutePath(absolutePath));
    },
  };
}

export function createRemoteWriteOperations(
  transport: RemoteTransport,
): WriteOperations {
  return {
    async writeFile(absolutePath, content) {
      await transport.writeFile(remoteAbsolutePath(absolutePath), content);
    },
    async mkdir(dir) {
      await transport.ensureDirectory(remoteAbsolutePath(dir));
    },
  };
}

export function createRemoteEditOperations(
  transport: RemoteTransport,
): EditOperations {
  return {
    async readFile(absolutePath) {
      return transport.readFile(remoteAbsolutePath(absolutePath));
    },
    async writeFile(absolutePath, content) {
      await transport.writeFile(remoteAbsolutePath(absolutePath), content);
    },
    async access(absolutePath) {
      const target = remoteAbsolutePath(absolutePath);
      const kind = await transport.statType(target);
      if (kind === "missing") {
        throw new Error(`ENOENT: no such file or directory, access '${target}'`);
      }
    },
  };
}

export function createRemoteGrepOperations(
  transport: RemoteTransport,
): GrepOperations {
  return {
    async isDirectory(absolutePath) {
      const target = remoteAbsolutePath(absolutePath);
      const kind = await transport.statType(target);
      if (kind === "missing") {
        throw new Error(`ENOENT: no such file or directory, stat '${target}'`);
      }
      return kind === "directory";
    },
    async readFile(absolutePath) {
      const buffer = await transport.readFile(remoteAbsolutePath(absolutePath));
      // Context lines come back as text; binary content is not greppable.
      return isBinary(buffer) ? "" : buffer.toString("utf8");
    },
  };
}

export function createRemoteFindOperations(
  transport: RemoteTransport,
): FindOperations {
  return {
    async exists(absolutePath) {
      const kind = await transport.statType(remoteAbsolutePath(absolutePath));
      return kind !== "missing";
    },
    async glob(pattern, cwd, options) {
      // Run the search on the HOST so a large tree is never synced locally.
      // `find` is everywhere; return absolute tool paths for pi's find contract.
      const remoteCwd = remoteAbsolutePath(cwd);
      const excludes = options.ignore
        .map((entry) => `-name ${shellQuote(entry)} -prune -o`)
        .join(" ");
      const limit = Number.isFinite(options.limit)
        ? Math.max(1, Math.trunc(options.limit))
        : 1000;
      const command = [
        "cd",
        shellQuote(remoteCwd),
        "&&",
        "find .",
        excludes,
        "-type f",
        "-name",
        shellQuote(pattern),
        "-print 2>/dev/null | head -n",
        String(limit),
      ].join(" ");

      const chunks: Buffer[] = [];
      const { exitCode } = await transport.exec(command, {
        cwd: remoteCwd,
        timeout: 30_000,
        onData: (chunk) => chunks.push(chunk),
      });
      // `find` exits non-zero on an unreadable subdirectory while still
      // printing the readable matches — only a total failure is an error.
      if (exitCode !== 0 && chunks.length === 0) {
        return [];
      }
      return Buffer.concat(chunks)
        .toString("utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => toolAbsolutePath(cwd, line.replace(/^\.\//, "")));
    },
  };
}

export function createRemoteLsOperations(
  transport: RemoteTransport,
): LsOperations {
  return {
    async exists(absolutePath) {
      const kind = await transport.statType(remoteAbsolutePath(absolutePath));
      return kind !== "missing";
    },
    async stat(absolutePath) {
      const target = remoteAbsolutePath(absolutePath);
      const kind = await transport.statType(target);
      if (kind === "missing") {
        throw new Error(`ENOENT: no such file or directory, stat '${target}'`);
      }
      return { isDirectory: () => kind === "directory" };
    },
    async readdir(absolutePath) {
      return transport.readdir(remoteAbsolutePath(absolutePath));
    },
  };
}

/** Every remote operations group, wired to one transport. */
export function createRemoteToolOperations(transport: RemoteTransport) {
  return {
    bash: createRemoteBashOperations(transport),
    read: createRemoteReadOperations(transport),
    write: createRemoteWriteOperations(transport),
    edit: createRemoteEditOperations(transport),
    grep: createRemoteGrepOperations(transport),
    find: createRemoteFindOperations(transport),
    ls: createRemoteLsOperations(transport),
  };
}

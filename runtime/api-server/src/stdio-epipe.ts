const STDIO_EPIPE_GUARD_SYMBOL = Symbol.for("miraos.runtime.stdioEpipeGuard");

// A peer that goes away mid-write surfaces asynchronously on the stream, not
// as a thrown error: EPIPE on POSIX pipes, `EOF` (errno -4095) on Windows
// named pipes, and the stream-state codes below when the pipe was already
// torn down. None of them are actionable — the child's exit handler reports
// the real failure — but an unhandled 'error' event kills the worker process.
const BENIGN_STREAM_CLOSE_CODES = new Set([
  "EPIPE",
  "EOF",
  "ECONNRESET",
  "EPROTO",
  "ERR_STREAM_DESTROYED",
  "ERR_STREAM_WRITE_AFTER_END",
  "ERR_STREAM_PREMATURE_CLOSE",
]);

function isBenignStreamCloseError(error: unknown): error is NodeJS.ErrnoException {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as NodeJS.ErrnoException;
  if (typeof candidate.code === "string" && BENIGN_STREAM_CLOSE_CODES.has(candidate.code)) {
    return true;
  }
  return candidate.errno === -4095 && candidate.syscall === "write";
}

function attachErrorGuard(
  stream: NodeJS.WritableStream | null | undefined,
  onUnexpected: (error: unknown) => void,
): void {
  if (!stream || typeof (stream as { on?: unknown }).on !== "function") {
    return;
  }
  const guardedStream = stream as NodeJS.WritableStream & { [STDIO_EPIPE_GUARD_SYMBOL]?: boolean };
  if (guardedStream[STDIO_EPIPE_GUARD_SYMBOL]) {
    return;
  }
  guardedStream[STDIO_EPIPE_GUARD_SYMBOL] = true;
  guardedStream.on("error", (error: unknown) => {
    if (isBenignStreamCloseError(error)) {
      return;
    }
    onUnexpected(error);
  });
}

export function installBenignStdioEpipeGuard(io: {
  stdout?: NodeJS.WritableStream | null;
  stderr?: NodeJS.WritableStream | null;
} = {}): void {
  const rethrow = (error: unknown): void => {
    throw error instanceof Error ? error : new Error(String(error));
  };
  attachErrorGuard(io.stdout ?? process.stdout, rethrow);
  attachErrorGuard(io.stderr ?? process.stderr, rethrow);
}

/**
 * Guards a child process stdin pipe. Write failures against a dead child are
 * routine (the CLI exits while a frame is in flight), so they are swallowed;
 * anything unexpected is logged instead of crashing the worker, whose own
 * synthetic `run_failed` event still carries the real cause.
 */
export function installBenignChildStdinGuard(
  stdin: NodeJS.WritableStream | null | undefined,
): void {
  attachErrorGuard(stdin, (error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[runtime] child stdin error: ${message}\n`);
  });
}

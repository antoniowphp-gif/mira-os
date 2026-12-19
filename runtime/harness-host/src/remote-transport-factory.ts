/**
 * Transport factory for remote SSH workspaces.
 *
 * Default remains the mature ssh2 transport. Setting
 * `MIRAOS_REMOTE_TRANSPORT=rust` switches to the Rust sidecar; if the binary is
 * missing we fall back to ssh2 with a warning unless
 * `MIRAOS_REMOTE_TRANSPORT_STRICT=1` is set.
 */

import fs from "node:fs";
import path from "node:path";

import type { RemoteWorkspaceTransport } from "./remote-tool-operations.js";
import { SshRemoteTransport, type SshTransportConfig } from "./remote-ssh-transport.js";
import { RustRemoteTransport } from "./rust-remote-transport.js";

export function resolveRustRemoteTransportBinary(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const executable =
    process.platform === "win32"
      ? "miraos-remote-transport.exe"
      : "miraos-remote-transport";
  const candidates: string[] = [];
  const explicit = env.MIRAOS_REMOTE_TRANSPORT_BIN?.trim();
  if (explicit) candidates.push(explicit);

  const cwd = process.cwd();
  candidates.push(
    path.join(cwd, "runtime", "remote-ssh-rs", "target", "release", executable),
    path.join(cwd, "runtime", "remote-ssh-rs", "target", "debug", executable),
    path.join(cwd, "remote-ssh-rs", "target", "release", executable),
  );
  const execDir = path.dirname(process.execPath);
  candidates.push(
    path.join(execDir, executable),
    path.join(execDir, "remote-transport", executable),
  );
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string })
    .resourcesPath;
  if (resourcesPath) {
    candidates.push(
      path.join(resourcesPath, "remote-transport", executable),
      path.join(resourcesPath, "runtime", "remote-transport", executable),
    );
  }
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

export function createRemoteSshTransport(
  config: SshTransportConfig,
  env: NodeJS.ProcessEnv = process.env,
): RemoteWorkspaceTransport {
  const mode = (env.MIRAOS_REMOTE_TRANSPORT ?? "ssh2").trim().toLowerCase();
  if (mode === "rust" || mode === "1" || mode === "true") {
    const binary = resolveRustRemoteTransportBinary(env);
    if (binary) {
      return new RustRemoteTransport(config, binary, { env });
    }
    const message =
      "[remote-transport] MIRAOS_REMOTE_TRANSPORT=rust but the sidecar binary was not found; falling back to ssh2.";
    if (env.MIRAOS_REMOTE_TRANSPORT_STRICT === "1") {
      throw new Error(message);
    }
    console.warn(message);
  }
  return new SshRemoteTransport(config);
}

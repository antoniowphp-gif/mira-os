// Shared api-anything configuration model — imported by BOTH the Electron main
// process (to build the MCP stdio invocation) and the renderer (to persist the
// user's card choices). Keep it dependency-free: no React, no electron, no fs.
//
// api-anything (https://github.com/goodnight000/api-anything) ships an MCP stdio
// server. MiraOS runs it as a LOCAL mcp_registry server: the desktop app bundles
// the npm package (out/api-anything, shipped as an extra resource) and launches
// its CLI with Electron in Node mode (ELECTRON_RUN_AS_NODE=1) so the child needs
// no system Node install and no network fetch on first use.
//
// Config model (Channels › site connectors):
//   enabled      — attach the server at all (generic tools: list_sites,
//                  list_operations, call_operation, … for every bundled site)
//   sites        — `--sites a,b`: those sites also expose each operation as its
//                  own tool. It never REMOVES access to other sites (api-anything
//                  has no per-site disable flag).
//   allowWrites  — `--allow-writes` exposes call_write_operation
//   allowLearn   — without it we pass `--no-learn`, which hides learn_site (it
//                  drives a browser to learn a new site; off by default)

export interface ApiAnythingConfig {
  enabled: boolean;
  sites: string[];
  allowWrites: boolean;
  allowLearn: boolean;
}

export const API_ANYTHING_SERVER_ID = "api-anything";
/** Learning/calls can drive a browser; the default 30s MCP timeout is too tight. */
export const API_ANYTHING_TIMEOUT_MS = 180_000;

export const DEFAULT_API_ANYTHING_CONFIG: ApiAnythingConfig = {
  enabled: false,
  sites: [],
  allowWrites: false,
  allowLearn: false,
};

// Site ids are the spec file names (hacker-news, dominos-au, yahoo-finance …).
const SITE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const MAX_SITES = 400;

function siteIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") {
      continue;
    }
    const id = value.trim().toLowerCase();
    if (!id || !SITE_ID_PATTERN.test(id) || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_SITES) {
      break;
    }
  }
  return out;
}

/** Validate the config coming across IPC before we trust it. */
export function normalizeApiAnythingConfig(value: unknown): ApiAnythingConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_API_ANYTHING_CONFIG };
  }
  const record = value as Record<string, unknown>;
  return {
    enabled: record.enabled === true,
    sites: siteIds(record.sites),
    allowWrites: record.allowWrites === true,
    allowLearn: record.allowLearn === true,
  };
}

/** The stdio invocation for the bundled CLI, or null when nothing should run. */
export function buildApiAnythingInvocation(params: {
  execPath: string;
  cliPath: string;
  config: ApiAnythingConfig;
}): { command: string[]; environment: Record<string, string> } | null {
  const { execPath, cliPath, config } = params;
  if (!config.enabled || !execPath.trim() || !cliPath.trim()) {
    return null;
  }
  const command = [execPath, cliPath, "mcp"];
  if (config.sites.length > 0) {
    command.push("--sites", config.sites.join(","));
  }
  if (config.allowWrites) {
    command.push("--allow-writes");
  }
  if (!config.allowLearn) {
    command.push("--no-learn");
  }
  return {
    command,
    environment: { ELECTRON_RUN_AS_NODE: "1" },
  };
}

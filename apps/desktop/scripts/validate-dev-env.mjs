import path from "node:path";
import process from "node:process";

import { loadDesktopEnv, resolveDesktopEnvPaths } from "./load-desktop-env.mjs";

const { preferredEnvPath, repoRoot } = resolveDesktopEnvPaths();
loadDesktopEnv();

function configured(name) {
  return (process.env[name] ?? "").trim();
}

// The runtime no longer needs a hosted control plane: the agent's model comes
// from a user-supplied provider (Settings → Model Providers, default
// ia.hostclube.com) written straight into runtime-config.json. A remote base
// URL is still allowed for anyone pointing at a real backend, but it is no
// longer required — so this only WARNS to keep the legacy setup discoverable.
const remoteBridgeBaseUrl =
  configured("MIRAOS_PROACTIVE_URL") ||
  configured("MIRAOS_CLI_PROACTIVE_URL") ||
  configured("MIRAOS_BACKEND_BASE_URL") ||
  configured("MIRAOS_DESKTOP_CONTROL_PLANE_BASE_URL");

if (!remoteBridgeBaseUrl) {
  const envFileLabel = path.relative(repoRoot, preferredEnvPath) || ".env";
  console.warn(
    "[validate-dev-env] No remote backend configured — running fully local.",
  );
  console.warn(
    `[validate-dev-env] Set your model provider in Settings → Model Providers (${envFileLabel} no longer needs a cloud backend).`,
  );
}
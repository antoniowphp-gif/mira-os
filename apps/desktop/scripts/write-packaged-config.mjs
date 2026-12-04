import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadDesktopEnv } from "./load-desktop-env.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(scriptDir, "..");
const outputDir = path.join(desktopRoot, "out");
const outputPath = path.join(outputDir, "miraos-config.json");

function resolveUpdateChannel() {
  const rawValue = (process.env.MIRAOS_RELEASE_CHANNEL || "").trim().toLowerCase();
  if (!rawValue || rawValue === "latest") {
    return "latest";
  }
  if (rawValue === "beta") {
    return "beta";
  }
  throw new Error(`Unsupported MIRAOS_RELEASE_CHANNEL: ${rawValue}`);
}

function resolveAppUpdateEnabled() {
  const explicitValue = (
    process.env.MIRAOS_ENABLE_APP_UPDATES || ""
  )
    .trim()
    .toLowerCase();
  if (["1", "true", "yes", "on"].includes(explicitValue)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(explicitValue)) {
    return false;
  }

  const releaseTag =
    process.env.RELEASE_TAG?.trim() ||
    process.env.MIRAOS_RELEASE_TAG?.trim() ||
    "";
  return Boolean(releaseTag);
}

async function loadDesktopEnvDefaults() {
  loadDesktopEnv({ includeProduction: true });
  return process.env;
}

const desktopEnvDefaults = await loadDesktopEnvDefaults();
const updateChannel = resolveUpdateChannel();
const appUpdateEnabled = resolveAppUpdateEnabled();

function resolveEnvValue(...names) {
  for (const name of names) {
    const fromProcess = process.env[name]?.trim();
    if (fromProcess) {
      return fromProcess;
    }
    const fromFile = desktopEnvDefaults[name]?.trim();
    if (fromFile) {
      return fromFile;
    }
  }
  return "";
}

function resolveMacWebAuthnKeychainAccessGroup() {
  // The Touch ID / platform WebAuthn access group is only safe when the
  // signed app is built with the matching Apple capability and provisioning
  // context. Treat it as an explicit opt-in so default Developer ID builds
  // remain launchable.
  return resolveEnvValue(
    "MIRAOS_MAC_WEBAUTHN_KEYCHAIN_ACCESS_GROUP",
  );
}

const macWebAuthnKeychainAccessGroup =
  resolveMacWebAuthnKeychainAccessGroup();

const config = {
  authBaseUrl: resolveEnvValue("MIRAOS_AUTH_BASE_URL"),
  authSignInUrl: resolveEnvValue("MIRAOS_AUTH_SIGN_IN_URL"),
  backendBaseUrl: resolveEnvValue("MIRAOS_BACKEND_BASE_URL"),
  webAppBaseUrl: resolveEnvValue(
    "MIRAOS_WEB_APP_BASE_URL",
    "WEB_APP_BASE_URL"
  ),
  desktopControlPlaneBaseUrl: resolveEnvValue(
    "MIRAOS_DESKTOP_CONTROL_PLANE_BASE_URL"
  ),
  projectsUrl: resolveEnvValue(
    "MIRAOS_PROJECTS_URL",
    "MIRAOS_CLI_PROJECTS_URL"
  ),
  marketplaceUrl: resolveEnvValue(
    "MIRAOS_MARKETPLACE_URL",
    "MIRAOS_CLI_MARKETPLACE_URL"
  ),
  proactiveUrl: resolveEnvValue(
    "MIRAOS_PROACTIVE_URL",
    "MIRAOS_CLI_PROACTIVE_URL"
  ),
  appUpdateEnabled,
  ...(macWebAuthnKeychainAccessGroup
    ? { macWebAuthnKeychainAccessGroup }
    : {}),
  ...(updateChannel === "beta" ? { updateChannel } : {}),
};

await fs.mkdir(outputDir, { recursive: true });
await fs.writeFile(outputPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

process.stdout.write(`[packaged-config] wrote ${outputPath}\n`);

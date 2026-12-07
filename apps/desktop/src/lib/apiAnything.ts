// Renderer-side state + IPC for the api-anything site connectors (Channels page).
//
// The choices live in localStorage (non-secret: which sites the user promoted to
// first-class tools, plus two CLI flags) and are pushed to the Electron main
// process, which writes them into the local workspace.yaml mcp_registry as a
// LOCAL stdio server. Nothing here touches a network service.

import { API_ANYTHING_SITES, type ApiAnythingSite } from "./apiAnythingCatalog.generated";
import {
  DEFAULT_API_ANYTHING_CONFIG,
  normalizeApiAnythingConfig,
  type ApiAnythingConfig,
} from "./apiAnythingConfig";

export { API_ANYTHING_SITES, type ApiAnythingSite, type ApiAnythingConfig };

const CONFIG_KEY = "miraos.apiAnything.config.v1";

function hasLocalStorage(): boolean {
  return typeof localStorage !== "undefined";
}

export function readApiAnythingConfig(): ApiAnythingConfig {
  if (!hasLocalStorage()) {
    return { ...DEFAULT_API_ANYTHING_CONFIG };
  }
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) {
      return { ...DEFAULT_API_ANYTHING_CONFIG };
    }
    return normalizeApiAnythingConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_API_ANYTHING_CONFIG };
  }
}

export function writeApiAnythingConfig(config: ApiAnythingConfig): void {
  if (!hasLocalStorage()) {
    return;
  }
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // best-effort — local UI state, not critical
  }
}

/** Push the config to main (writes/removes the workspace.yaml server entry).
 * Returns main's verdict so the UI can surface "CLI missing" instead of silently
 * attaching a server that cannot start. */
export async function applyApiAnythingConfig(
  config: ApiAnythingConfig,
): Promise<{ ok: boolean; detail?: string }> {
  const api = window.electronAPI?.mcpMarketplace;
  if (!api?.attachLocalApiAnything) {
    return { ok: false, detail: "Desktop bridge unavailable." };
  }
  try {
    return await api.attachLocalApiAnything(config);
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : "Request failed.",
    };
  }
}

/** Host of a site's base URL, for the card subtitle (falls back to the raw value). */
export function siteHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  }
}

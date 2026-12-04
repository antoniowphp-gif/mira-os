import { useSetAtom } from "jotai";
import { useCallback } from "react";

import {
  customizeTabAtom,
  focusModeAtom,
  projectViewAtom,
  workspaceOverlayAtom,
} from "./state/ui";

/** Where an old MiraHub "discover" path points in the local-first fork. */
type DiscoverTab = "apps" | "skills" | "capabilities" | "mcps";

/**
 * Map a hosted MiraHub marketplace path onto the equivalent LOCAL store tab.
 *
 * MiraHub was a hosted social surface that also carried the marketplace. The
 * fork has neither the social feed nor a reachable hub host — but the stores it
 * fronted (MiraApps, skills, combos, MCP servers) already exist natively in
 * Customize. So "Browse skills" still works; it just lands on the local pane
 * instead of a web page that fails to load.
 *
 * Returns null for paths with no local equivalent (threads, compose, the feed):
 * callers get a no-op rather than a dead surface.
 */
export function discoverTabForPath(path?: string | null): DiscoverTab | null {
  const normalized = (path ?? "").toLowerCase();
  if (!normalized) {
    return "apps";
  }
  if (normalized.includes("type=skill")) {
    return "skills";
  }
  if (normalized.includes("type=capability") || normalized.includes("combo")) {
    return "capabilities";
  }
  if (normalized.includes("type=mcp")) {
    return "mcps";
  }
  if (
    normalized.includes("type=holaapp") ||
    normalized.includes("marketplace") ||
    normalized.includes("apps")
  ) {
    return "apps";
  }
  return null;
}

/**
 * Open a local store pane. Replaces the old MiraHub overlay: a bare call lands on
 * the Apps tab; a `/marketplace?type=…` path selects the matching tab.
 *
 * Social-only paths (a shared post, the composer, the feed) have no local
 * destination and are ignored.
 */
export function useOpenDiscover() {
  const setProjectView = useSetAtom(projectViewAtom);
  const setWorkspaceOverlay = useSetAtom(workspaceOverlayAtom);
  const setFocusMode = useSetAtom(focusModeAtom);
  const setCustomizeTab = useSetAtom(customizeTabAtom);
  return useCallback(
    (path?: string) => {
      const tab = discoverTabForPath(path);
      if (!tab) {
        return;
      }
      setProjectView(null);
      setFocusMode(false);
      setCustomizeTab(tab);
      setWorkspaceOverlay("customize");
    },
    [setProjectView, setFocusMode, setCustomizeTab, setWorkspaceOverlay],
  );
}
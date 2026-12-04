import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// This test lives in `src/components/layout/shell/`.
const shellDir = __dirname;
const layoutDir = path.join(__dirname, "..");
const srcDir = path.join(__dirname, "..", "..", "..");
const desktopDir = path.join(srcDir, "..");

test("the app does not open onto the hosted hub", async () => {
  const uiSource = await readFile(path.join(shellDir, "state", "ui.ts"), "utf8");
  // The initial overlay used to be "holahub" — a host that does not resolve, so
  // every launch painted a connection error over the chat.
  assert.doesNotMatch(
    uiSource,
    /workspaceOverlayAtom = atom<WorkspaceOverlay \| null>\("holahub"\)/,
  );
  assert.match(
    uiSource,
    /workspaceOverlayAtom = atom<WorkspaceOverlay \| null>\(null\)/,
  );
});

test("no render surface is wired to load the hub web app", async () => {
  const appShellSource = await readFile(
    path.join(shellDir, "AppShell.tsx"),
    "utf8",
  );
  assert.doesNotMatch(appShellSource, /holaAppId="holahub"/);
});

test("Discover routes to local store tabs instead of the hub overlay", async () => {
  const source = await readFile(path.join(shellDir, "useOpenDiscover.ts"), "utf8");

  // Local stores, not a web surface.
  assert.match(source, /setCustomizeTab/);
  assert.match(source, /setWorkspaceOverlay\("customize"\)/);
  assert.doesNotMatch(source, /setWorkspaceOverlay\("holahub"\)/);

  // Each hosted marketplace kind maps to its local tab.
  assert.match(source, /type=skill[^]*"skills"/);
  assert.match(source, /type=capability[^]*"capabilities"/);
  assert.match(source, /type=mcp[^]*"mcps"/);
  // Social-only paths resolve to nothing rather than a dead surface.
  assert.match(source, /return null;/);
});

test("hub publishing is gated off, so it is not offered when it cannot work", async () => {
  const gate = await readFile(path.join(srcDir, "lib", "hubFeatures.ts"), "utf8");
  assert.match(gate, /export const HUB_FEATURES_ENABLED = false/);

  for (const file of [
    ["panes", "ChatPane", "ChatHeader.tsx"],
    ["panes", "ChatPane", "AssistantTurn", "Outputs.tsx"],
    ["panes", "ChatPane", "AssistantTurn", "ActionsMenu.tsx"],
    ["panes", "ChatPane", "ChatContextPopover.tsx"],
  ]) {
    const filePath = path.join(srcDir, "components", ...file);
    const source = await readFile(filePath, "utf8");
    assert.match(
      source,
      /HUB_FEATURES_ENABLED/,
      `${file.at(-1)} must gate its share action on HUB_FEATURES_ENABLED`,
    );
  }
});

test("the boot splash has no glow layer (the visual blur behind the logo)", async () => {
  const splashSource = await readFile(
    path.join(layoutDir, "BootSplash.tsx"),
    "utf8",
  );
  assert.doesNotMatch(splashSource, /radial-gradient/);

  const html = await readFile(path.join(desktopDir, "index.html"), "utf8");
  assert.doesNotMatch(html, /boot-splash-glow/);
  assert.doesNotMatch(html, /radial-gradient/);
});
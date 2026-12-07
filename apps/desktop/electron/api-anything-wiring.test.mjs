import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

// Source-contract checks for the api-anything site connectors. These guard the
// wiring that spans four surfaces (IPC channel, main-process writer, bundled
// resource, Channels UI) and the generated catalog — all things a pure unit test
// of the config model cannot see. Regexes are newline-tolerant because the
// working copy may hold CRLF line endings.

const desktopRoot = path.resolve(import.meta.dirname, "..");

async function read(...segments) {
  return readFile(path.join(desktopRoot, ...segments), "utf-8");
}

test("Channels page renders the site-connector cards", async () => {
  const pane = await read("src", "components", "panes", "ChannelsPane.tsx");
  assert.match(pane, /import\s*\{\s*ApiAnythingCards\s*\}\s*from\s*"\.\/ApiAnythingCards"/);
  assert.match(pane, /sectionLabel\("Site connectors"\)/);
  assert.match(pane, /<ApiAnythingCards\s*\/>/);
});

test("main writes a LOCAL mcp_registry entry for api-anything", async () => {
  const main = await read("electron", "main.ts");
  assert.match(main, /"mcpMarketplace:apiAnything"/);
  assert.match(main, /servers\[params\.id\]\s*=\s*\{[\s\S]*?type:\s*"local"/);
  assert.match(main, /resolveApiAnythingCliPath/);
  assert.match(main, /resourcesPath,\s*"api-anything"/);
  assert.match(main, /ELECTRON_RUN_AS_NODE|buildApiAnythingInvocation/);
});

test("preload exposes the api-anything bridge method", async () => {
  const preload = await read("electron", "preload.ts");
  assert.match(preload, /attachLocalApiAnything:/);
  assert.match(preload, /"mcpMarketplace:apiAnything"/);
});

test("packaged app ships the bundled api-anything package", async () => {
  const builder = await read("electron-builder.config.cjs");
  // `from` must be the staged node_modules: electron-builder drops a mapping
  // whose source root has a top-level node_modules entry.
  assert.match(
    builder,
    /from:\s*"out\/api-anything\/node_modules",\s*to:\s*"api-anything\/node_modules"/,
  );
  assert.doesNotMatch(builder, /from:\s*"out\/api-anything",\s*to:\s*"api-anything"/);
  const pkg = JSON.parse(await read("package.json"));
  assert.match(pkg.scripts.prebuild, /stage-api-anything\.mjs/);
  assert.match(pkg.scripts.predev, /stage-api-anything\.mjs/);
});

test("generated catalog carries the bundled site specs", async () => {
  const catalog = await read("src", "lib", "apiAnythingCatalog.generated.ts");
  const sites = catalog.match(/^\t\tname: "/gm) ?? [];
  const operations = catalog.match(/^\t\t\t\{ name: "/gm) ?? [];
  assert.ok(sites.length >= 100, `expected >= 100 sites, saw ${sites.length}`);
  assert.ok(
    operations.length >= 300,
    `expected >= 300 operations, saw ${operations.length}`,
  );
});

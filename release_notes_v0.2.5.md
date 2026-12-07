# MiraOS v0.2.5

## New: api-anything site connectors (Channels)

**Settings › Channels › Site connectors** now ships
[api-anything](https://github.com/goodnight000/api-anything) — call websites that
have no API — as a configurable card grid for the agent.

- **115 public sites, 348 known read operations** bundled with the app
  (catalog generated from the upstream `sites/*.json` specs).
- **One card per site.** Turning a card on promotes that site's operations to
  first-class tools (`hacker-news__frontPage`, …); the generic
  `call_operation` tool still reaches every bundled site.
- **Two flags as switches:** *Allow write operations*
  (`--allow-writes` → `call_write_operation`) and *Allow learning new sites*
  (`learn_site`, drives a local browser; off by default).
- **No Node install, no account, no key, no network on first use.** The npm
  package is staged into the app and launched through Electron itself in Node
  mode (`ELECTRON_RUN_AS_NODE=1`) as a local stdio MCP server written to the
  workspace `mcp_registry`.
- Choices persist locally (localStorage) and self-heal on mount; the card
  section reports when a build is missing the bundled CLI instead of attaching a
  dead server.
- Tools appear in the agent on the **next message** (MCP tools are discovered
  per turn).

Known limitation: api-anything has no per-site disable flag, so an off card
removes first-class per-op tools but not generic access.

## Fixed

- api-anything CLI resolution works in both dev (`out/api-anything`) and the
  packaged app (`<resources>/api-anything`); no `allowlist` entries are written
  for the local server, because any explicit allowlist would filter its
  run-time-discovered tools out.

## Internal

- `scripts/generate-api-anything-catalog.mjs` — regenerate the committed catalog
  from a `vendor/api-anything` checkout (`--check` for CI).
- `apps/desktop/scripts/stage-api-anything.mjs` — pin/install the bundled
  package (cached by version); wired into `predev` (soft) and `prebuild`.
- New tests: `electron/api-anything.test.ts` (config normalization + invocation
  building) and `electron/api-anything-wiring.test.mjs` (IPC, main writer,
  preload bridge, packaged resource, catalog size).
- Docs: `docs/api-anything-integration.md`.

## Assets

- Windows: `MiraOS-windows-x64-setup.exe`
- Linux: `MiraOS-linux-x64.AppImage`, `MiraOS-linux-x64.deb`,
  `MiraOS-runtime-linux-x64.tar.gz`

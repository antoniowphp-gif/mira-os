# api-anything site connectors

MiraOS bundles [api-anything](https://github.com/goodnight000/api-anything) — an
MCP server that calls websites that have no API — and exposes its catalog as
configurable cards under **Settings › Channels › Site connectors**.

## What ships

| Piece | Path |
| --- | --- |
| Site catalog (generated) | `apps/desktop/src/lib/apiAnythingCatalog.generated.ts` |
| Shared config model | `apps/desktop/src/lib/apiAnythingConfig.ts` |
| Renderer state + IPC | `apps/desktop/src/lib/apiAnything.ts` |
| Card UI | `apps/desktop/src/components/panes/ApiAnythingCards.tsx` |
| Electron main (workspace.yaml write) | `apps/desktop/electron/main.ts` (`syncApiAnythingServer`) |
| Bundled npm package | `apps/desktop/out/api-anything/node_modules` → `<resources>/api-anything/node_modules` |

The catalog is generated from the upstream `sites/*.json` specs:

```sh
git clone --depth 1 https://github.com/goodnight000/api-anything.git vendor/api-anything
node scripts/generate-api-anything-catalog.mjs          # rewrite the generated module
node scripts/generate-api-anything-catalog.mjs --check  # CI: fail when stale
```

`vendor/` is git-ignored; only the generated module is committed.

## How it runs

`apps/desktop/scripts/stage-api-anything.mjs` installs the pinned npm package into
`apps/desktop/out/api-anything` (cached by version). electron-builder copies the
staged `node_modules` to `<resources>/api-anything/node_modules`, and the main
process writes a **local** MCP server entry into the workspace `workspace.yaml`:

```yaml
mcp_registry:
  servers:
    api-anything:
      type: local
      command:
        - C:\Program Files\MiraOS\MiraOS.exe
        - C:\Program Files\MiraOS\resources\api-anything\node_modules\api-anything\dist\cli.js
        - mcp
        - --sites
        - hacker-news,goodreads
      enabled: true
      timeout_ms: 180000
      environment:
        ELECTRON_RUN_AS_NODE: "1"
```

The executable is Electron itself in Node mode, so the child needs **no system
Node install and no network fetch** on first use. The runtime spawns it as a
stdio MCP server exactly like any other local server.

No `allowlist.tool_ids` entries are written for `api-anything`: they are
discovered at run time, and any explicit allowlist would filter them out before
they are known (empty allowlist = all discovered tools from enabled servers).

## Card semantics

| Card / switch | Effect |
| --- | --- |
| Master switch | Attaches/detaches the server at all |
| Site card | Adds the site id to `--sites`; each of its operations becomes its own tool (`hacker-news__frontPage`, …) |
| Allow write operations | `--allow-writes` → exposes `call_write_operation` |
| Allow learning new sites | omitting `--no-learn` → exposes `learn_site` (drives a local browser) |

**Important limitation:** api-anything has no per-site disable flag. Disabled
cards do not remove access — the generic `call_operation` tool can still reach
every bundled site (115 sites / 348 read operations at the time of writing).
Cards only decide which sites get first-class per-op tools.

Changes apply to the agent on the **next message** (MCP tools are discovered per
turn).

## Tests

```sh
cd apps/desktop
node --import tsx --test electron/api-anything.test.ts
node --test electron/api-anything-wiring.test.mjs
```

The smoke check used while building this integration (not committed): spawn the
CLI with `mcp --sites hacker-news --no-learn`, send `initialize` + `tools/list`,
expect the generic tools (`list_sites`, `find_context`, `list_operations`,
`call_operation`, `call_batch`, `get_result`) plus `hacker-news__*` per-op tools.

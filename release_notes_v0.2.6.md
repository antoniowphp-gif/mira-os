# MiraOS v0.2.6

## Fixed: site connectors were not actually bundled

v0.2.5 shipped the api-anything UI and MCP wiring, but the npm package itself
never made it into the installers: electron-builder's copy filter rejects any
resource mapping whose **source root** contains a top-level `node_modules`
entry, and `out/api-anything` was exactly that shape. The installer grew by
about 60 KB instead of ~5 MB, and every site card would have failed at launch
because the bundled CLI was missing.

- The resource mapping now points at the staged `node_modules` itself
  (`out/api-anything/node_modules` → `<resources>/api-anything/node_modules`),
  which the filter accepts.
- `scripts/run-electron-builder.mjs` now verifies the produced app and **fails
  the build** when `<resources>/api-anything/node_modules/api-anything/dist/cli.js`
  is absent, so a silently dropped mapping cannot ship again.
- The wiring test pins the new mapping and rejects the old one.

Verified locally with `electron-builder --win dir`: 4,971 files / 42.27 MB under
`resources/api-anything`, CLI present.

## Site connectors (unchanged from v0.2.5)

**Settings › Channels › Site connectors**: 115 public sites, 348 read
operations, one card per site, write and learn switches, bundled with the app
(no Node install, no account, no key).

## Assets

- Windows: `MiraOS-windows-x64-setup.exe`
- Linux: `MiraOS-linux-x64.AppImage`, `MiraOS-linux-x64.deb`,
  `MiraOS-runtime-linux-x64.tar.gz`

#!/usr/bin/env node
// Stages the api-anything npm package under apps/desktop/out/api-anything so the
// MCP stdio server can be launched without a system Node install and without a
// network fetch on first use.
//
// electron-builder copies out/api-anything into the packaged app's resources
// (`api-anything/`), and electron/main.ts resolves the CLI at
// <resources>/api-anything/node_modules/api-anything/dist/cli.js.
//
// Usage:
//   node scripts/stage-api-anything.mjs          # hard failure on error (build)
//   node scripts/stage-api-anything.mjs --soft   # warn and continue (dev)
//
// Cached: a matching installed version + dist/cli.js skips the npm install.

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, "..");
const outDir = path.join(desktopRoot, "out", "api-anything");
const packageDir = path.join(outDir, "node_modules", "api-anything");
const cliPath = path.join(packageDir, "dist", "cli.js");
// Pinned so a build is reproducible; bump deliberately when adopting a new release.
const PINNED_VERSION = "0.6.1";
const soft = process.argv.includes("--soft");

function log(message) {
  console.log(`[api-anything] ${message}`);
}

function installedVersion() {
  try {
    const raw = fs.readFileSync(path.join(packageDir, "package.json"), "utf-8");
    return JSON.parse(raw).version ?? null;
  } catch {
    return null;
  }
}

function bail(message) {
  if (soft) {
    console.warn(`[api-anything] skipped: ${message}`);
    process.exit(0);
  }
  console.error(`[api-anything] ${message}`);
  process.exit(1);
}

async function main() {
  if (process.env.MIRAOS_SKIP_API_ANYTHING_STAGE === "1") {
    log("stage skipped by MIRAOS_SKIP_API_ANYTHING_STAGE");
    return;
  }
  if (installedVersion() === PINNED_VERSION && fs.existsSync(cliPath)) {
    log(`api-anything@${PINNED_VERSION} already staged`);
    return;
  }

  fs.mkdirSync(outDir, { recursive: true });
  log(`installing api-anything@${PINNED_VERSION} into ${path.relative(desktopRoot, outDir)}`);
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  try {
    await execFileAsync(
      npm,
      [
        "install",
        "--prefix",
        outDir,
        "--omit=dev",
        "--no-audit",
        "--no-fund",
        "--no-save",
        `api-anything@${PINNED_VERSION}`,
      ],
      { shell: process.platform === "win32", maxBuffer: 32 * 1024 * 1024 },
    );
  } catch (error) {
    bail(
      `npm install failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }

  if (!fs.existsSync(cliPath)) {
    bail(`installed package is missing dist/cli.js at ${cliPath}`);
    return;
  }
  log(`staged api-anything@${installedVersion() ?? PINNED_VERSION}`);
}

await main();

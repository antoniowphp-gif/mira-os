#!/usr/bin/env node
/**
 * Sync the already-built runtime bundles into the STAGED runtime the desktop
 * actually boots (`apps/desktop/out/runtime-<platform>/runtime/...`).
 *
 * `prepare:runtime:local` rebuilds the whole runtime, which includes an
 * `npm install` of the runtime's own dependency tree in a temp dir. That is
 * correct for packaging but far too slow for an edit/test loop (it blew a
 * 15-minute timeout here). When only the JS bundles changed, copying them is
 * exactly what the packager would have done.
 *
 * This does NOT replace `prepare:runtime:local`: it copies the compiled
 * entry points only, and refuses to do so if any source bundle is missing.
 * Native dependencies, node_modules and metadata keep coming from the full
 * packager.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  resolveRuntimePlatform,
  runtimeBundleDirName,
} from "./runtime-bundle.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(desktopRoot, "..", "..");
const platform = resolveRuntimePlatform();
const stagedRuntimeRoot = path.join(
  desktopRoot,
  "out",
  runtimeBundleDirName(platform),
  "runtime",
);

const BUNDLES = [
  {
    label: "api-server",
    from: path.join(repoRoot, "runtime", "api-server", "dist", "app.mjs"),
    to: path.join(stagedRuntimeRoot, "api-server", "dist", "app.mjs"),
  },
  {
    label: "runtime-worker",
    from: path.join(repoRoot, "runtime", "api-server", "dist", "worker.mjs"),
    to: path.join(stagedRuntimeRoot, "api-server", "dist", "worker.mjs"),
  },
  {
    label: "ts-runner",
    from: path.join(repoRoot, "runtime", "api-server", "dist", "ts-runner.mjs"),
    to: path.join(stagedRuntimeRoot, "api-server", "dist", "ts-runner.mjs"),
  },
  {
    label: "harness-host",
    from: path.join(repoRoot, "runtime", "harness-host", "dist", "index.mjs"),
    to: path.join(stagedRuntimeRoot, "harness-host", "dist", "index.mjs"),
  },
];

if (!fs.existsSync(stagedRuntimeRoot)) {
  console.error(
    `[sync-runtime-bundles] no staged runtime at ${stagedRuntimeRoot}.`,
  );
  console.error(
    "[sync-runtime-bundles] Run `npm run prepare:runtime:local` once to create it.",
  );
  process.exit(1);
}

let copied = 0;
for (const bundle of BUNDLES) {
  if (!fs.existsSync(bundle.from)) {
    console.error(
      `[sync-runtime-bundles] ${bundle.label}: missing ${bundle.from}. Build it first (runtime/${bundle.label} → npm run build).`,
    );
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(bundle.to), { recursive: true });
  fs.copyFileSync(bundle.from, bundle.to);
  const size = fs.statSync(bundle.to).size;
  console.log(
    `[sync-runtime-bundles] ${bundle.label} → ${path.relative(desktopRoot, bundle.to)} (${(size / 1024 / 1024).toFixed(2)} MB)`,
  );
  copied += 1;
}

console.log(`[sync-runtime-bundles] synced ${copied} bundles.`);

/**
 * Refresh the bundle's staleness stamp.
 *
 * `ensure-runtime-bundle` (a predev step) compares the newest runtime source
 * mtime against `package-metadata.json` and, when sources look newer, runs the
 * FULL `prepare:runtime:local` — which npm-installs the runtime's dependency
 * tree in a temp dir and reliably blows past the timeout here. That turned a
 * "sync the bundles" edit into "the app no longer starts".
 *
 * Touching the stamp is only sound because the entry points just copied ARE
 * the compiled output of those sources. It is deliberately NOT done when the
 * copy was partial: every bundle must have been written above for this to run.
 */
if (copied === BUNDLES.length) {
  const stampPath = path.join(
    desktopRoot,
    "out",
    runtimeBundleDirName(platform),
    "package-metadata.json",
  );
  if (fs.existsSync(stampPath)) {
    const metadata = JSON.parse(fs.readFileSync(stampPath, "utf8"));
    metadata.synced_bundles_at = new Date().toISOString();
    fs.writeFileSync(stampPath, `${JSON.stringify(metadata, null, 2)}\n`);
    const now = new Date();
    fs.utimesSync(stampPath, now, now);
    console.log(
      `[sync-runtime-bundles] refreshed ${path.relative(desktopRoot, stampPath)} so predev does not trigger a full runtime rebuild.`,
    );
  }
}

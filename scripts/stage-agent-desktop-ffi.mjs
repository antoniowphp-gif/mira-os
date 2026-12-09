#!/usr/bin/env node
// Stages the agent-desktop FFI cdylib under vendor/agent-desktop-ffi so the
// runtime API server can dlopen it in-process (see
// runtime/api-server/src/agent-desktop-native.ts).
//
// The npm `agent-desktop` package ships ONLY the CLI binary — the cdylib lives
// on the upstream GitHub releases as
//   agent-desktop-ffi-v<version>-<target>.tar.gz   (Unix)
//   agent-desktop-ffi-v<version>-<target>.zip      (Windows)
// Each archive unpacks to a directory of the same name with lib/, include/,
// LICENSE and (on Unix) SHA256SUMS.
//
// Usage:
//   node scripts/stage-agent-desktop-ffi.mjs          # hard failure (build)
//   node scripts/stage-agent-desktop-ffi.mjs --soft   # warn and continue (dev)
//
// Bypasses:
//   MIRAOS_AGENT_DESKTOP_FFI_PATH          use an already-staged lib (skip download)
//   MIRAOS_SKIP_AGENT_DESKTOP_FFI_STAGE=1  skip staging entirely
//   MIRAOS_AGENT_DESKTOP_FFI_VERSION       override the pinned version

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const vendorDir = path.join(repoRoot, "vendor");
const destDir = path.join(vendorDir, "agent-desktop-ffi");
const markerPath = path.join(destDir, ".stage-version");

// Pinned so a build is reproducible; bump deliberately when adopting an
// upstream release (also bump the matching version in agent-desktop-native.ts).
const PINNED_VERSION = "1.3.1";
const RELEASES_REPO = "vercel-labs/agent-desktop";

const TARGETS = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-arm64": "aarch64-unknown-linux-gnu",
  "linux-x64": "x86_64-unknown-linux-gnu",
  "win32-arm64": "aarch64-pc-windows-msvc",
  "win32-x64": "x86_64-pc-windows-msvc",
};

const LIBRARY_FILE_NAMES = {
  win32: "agent_desktop_ffi.dll",
  darwin: "libagent_desktop_ffi.dylib",
  linux: "libagent_desktop_ffi.so",
};

function resolveVersion() {
  const override = (process.env.MIRAOS_AGENT_DESKTOP_FFI_VERSION || "").trim();
  return override || PINNED_VERSION;
}

function resolveTarget(platform = process.platform, arch = process.arch) {
  return TARGETS[`${platform}-${arch}`] ?? null;
}

function log(message) {
  process.stdout.write(`[agent-desktop-ffi] ${message}\n`);
}

function bail(message, soft) {
  if (soft) {
    process.stderr.write(`[agent-desktop-ffi] skipped: ${message}\n`);
    return false;
  }
  throw new Error(message);
}

function libraryPath(platform = process.platform) {
  const fileName = LIBRARY_FILE_NAMES[platform];
  return fileName ? path.join(destDir, "lib", fileName) : null;
}

function stagedVersion() {
  try {
    return fs.readFileSync(markerPath, "utf-8").trim();
  } catch {
    return null;
  }
}

// Windows has bsdtar at System32\tar.exe; a GNU tar from PATH misreads
// drive-letter paths. Same resolution the agent-desktop npm package uses.
function tarCommand(platform = process.platform) {
  if (platform !== "win32") {
    return "tar";
  }
  const systemRoot = process.env.SystemRoot || process.env.windir;
  if (!systemRoot) {
    return "tar";
  }
  const inBox = path.join(systemRoot, "System32", "tar.exe");
  return fs.existsSync(inBox) ? inBox : "tar";
}

function sha256(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

// The archive carries SHA256SUMS on Unix (Windows archives do not), listing
// lib/*, include/* and LICENSE relative to the archive root.
function verifyChecksums(stageRoot) {
  const sumsPath = path.join(stageRoot, "SHA256SUMS");
  if (!fs.existsSync(sumsPath)) {
    log("no SHA256SUMS in archive (Windows); skipping content verification");
    return;
  }
  const lines = fs.readFileSync(sumsPath, "utf-8").split(/\r?\n/).filter(Boolean);
  let checked = 0;
  for (const line of lines) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    const [, expected, relative] = match;
    const target = path.join(stageRoot, relative);
    if (!fs.existsSync(target)) {
      throw new Error(`SHA256SUMS lists a missing file: ${relative}`);
    }
    const actual = sha256(target);
    if (actual.toLowerCase() !== expected.toLowerCase()) {
      throw new Error(`checksum mismatch for ${relative}: expected ${expected}, got ${actual}`);
    }
    checked += 1;
  }
  log(`verified ${checked} archive entries against SHA256SUMS`);
}

async function download(url, destination) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`download failed (${response.status} ${response.statusText}): ${url}`);
  }
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(destination));
}

/**
 * Downloads and unpacks the pinned cdylib into vendor/agent-desktop-ffi.
 * Idempotent: a matching .stage-version plus a present library skips the work.
 */
export async function stageAgentDesktopFfi({ soft = false, force = false } = {}) {
  if (process.env.MIRAOS_SKIP_AGENT_DESKTOP_FFI_STAGE === "1") {
    log("stage skipped by MIRAOS_SKIP_AGENT_DESKTOP_FFI_STAGE");
    return { staged: false, reason: "skipped" };
  }
  if ((process.env.MIRAOS_AGENT_DESKTOP_FFI_PATH || "").trim()) {
    log("stage skipped: MIRAOS_AGENT_DESKTOP_FFI_PATH is set");
    return { staged: false, reason: "explicit-path" };
  }

  const version = resolveVersion();
  const target = resolveTarget();
  if (!target) {
    return { staged: false, ...(bail(`no agent-desktop FFI target for ${process.platform}-${process.arch}`, soft) ?? {}) };
  }
  const lib = libraryPath();
  if (!lib) {
    return { staged: false, ...(bail(`no agent-desktop FFI library name for ${process.platform}`, soft) ?? {}) };
  }

  if (!force && stagedVersion() === version && fs.existsSync(lib)) {
    log(`agent-desktop-ffi@${version} (${target}) already staged`);
    return { staged: false, reason: "cached" };
  }

  const extension = process.platform === "win32" ? "zip" : "tar.gz";
  const archiveName = `agent-desktop-ffi-v${version}-${target}.${extension}`;
  const url = `https://github.com/${RELEASES_REPO}/releases/download/v${version}/${archiveName}`;
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-desktop-ffi-"));

  try {
    const archivePath = path.join(workDir, archiveName);
    log(`downloading ${archiveName}`);
    try {
      await download(url, archivePath);
    } catch (error) {
      return {
        staged: false,
        ...(bail(
          `download failed: ${error instanceof Error ? error.message : String(error)}`,
          soft,
        ) ?? {}),
      };
    }

    const extractDir = path.join(workDir, "extract");
    fs.mkdirSync(extractDir, { recursive: true });
    log("extracting archive");
    const tar = tarCommand();
    // bsdtar handles both zip and tar.gz; GNU tar on Linux handles only the latter.
    await execFileAsync(tar, ["-xf", archivePath, "-C", extractDir], {
      maxBuffer: 16 * 1024 * 1024,
    });

    const entries = fs.readdirSync(extractDir);
    if (entries.length !== 1) {
      throw new Error(`expected one directory in ${archiveName}, found ${entries.length}`);
    }
    const stageRoot = path.join(extractDir, entries[0]);

    verifyChecksums(stageRoot);

    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(stageRoot)) {
      fs.cpSync(path.join(stageRoot, entry), path.join(destDir, entry), { recursive: true });
    }
    fs.writeFileSync(markerPath, `${version}\n`);

    if (!fs.existsSync(lib)) {
      throw new Error(`staged archive does not contain ${path.relative(repoRoot, lib)}`);
    }
    log(`staged agent-desktop-ffi@${version} (${target}) at ${path.relative(repoRoot, destDir)}`);
    return { staged: true, version, target };
  } catch (error) {
    return {
      staged: false,
      ...(bail(error instanceof Error ? error.message : String(error), soft) ?? {}),
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function isDirectRun() {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  const soft = process.argv.includes("--soft");
  const force = process.argv.includes("--force");
  try {
    await stageAgentDesktopFfi({ soft, force });
  } catch (error) {
    process.stderr.write(
      `[agent-desktop-ffi] ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
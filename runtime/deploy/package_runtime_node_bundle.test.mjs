import test from "node:test";
import assert from "node:assert/strict";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildWindowsRuntimeCmdLauncherSource,
  buildWindowsRuntimeLauncherSource
} from "./package_windows_runtime.mjs";
import { startWindowsRuntime } from "./bootstrap/windows.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildRuntimeRootPath = path.join(__dirname, "build_runtime_root.mjs");
const macosPackagerPath = path.join(__dirname, "package_macos_runtime.sh");
const linuxPackagerPath = path.join(__dirname, "package_linux_runtime.sh");
const windowsPackagerPath = path.join(__dirname, "package_windows_runtime.mjs");

for (const targetPath of [macosPackagerPath, linuxPackagerPath]) {
  test(`${path.basename(targetPath)} bundles local node and python runtimes and exports them`, async () => {
    const source = await readFile(targetPath, "utf8");
    const targetPlatform = path.basename(targetPath).includes("macos") ? "macos" : "linux";

    assert.match(
      source,
      /(?:npm install --prefix "\$\{BUILD_NODE_RUNTIME_DIR\}" "node@\$\{NODE_VERSION\}" "npm@\$\{NPM_VERSION\}"|bun add "node@\$\{NODE_VERSION\}" "npm@\$\{NPM_VERSION\}")/,
    );
    // The pinned Node must stay a 24.15+ release: the bundled npm 12 declares
    // engines.node "^22.22.2 || ^24.15.0 || >=26.0.0", and an older 24.x pin
    // makes every packaging run warn about an unsupported combination. Assert
    // the FLOOR rather than one literal, so bumping Node does not fail a test
    // that is really about compatibility.
    const nodePin = source.match(/DEFAULT_RUNTIME_NODE_VERSION="(\d+)\.(\d+)\.(\d+)"/);
    assert.ok(nodePin, "linux packager must pin a runtime Node version");
    const [, major, minor] = nodePin;
    assert.equal(Number(major), 24, "runtime Node is expected on the 24 line");
    assert.ok(
      Number(minor) >= 15,
      `runtime Node must be >= 24.15.0 for the bundled npm 12 (got 24.${minor})`,
    );
    assert.match(source, /NODE_VERSION="\$\{MIRAOS_RUNTIME_NODE_VERSION:-\$\{DEFAULT_RUNTIME_NODE_VERSION\}\}"/);
    assert.match(source, /BUILD_NODE_RUNTIME_DIR="\$\{STAGING_ROOT\}\/build-node-runtime"/);
    assert.match(source, /build_runtime_root\.mjs/);
    assert.match(source, /cp -R "\$\{BUILD_NODE_RUNTIME_DIR\}" "\$\{NODE_RUNTIME_DIR\}"/);
    assert.match(source, new RegExp(`node "\\$\\{SCRIPT_DIR\\}/stage_python_runtime\\.mjs" "\\$\\{OUTPUT_ROOT\\}" "${targetPlatform}"`));
    assert.match(source, /TOOLCHAIN_ROOT="\$\{MIRAOS_RUNTIME_TOOLCHAIN_ROOT:-\$\{BUNDLE_ROOT\}\}"/);
    assert.match(source, /BUNDLED_NODE_BIN="\$\{TOOLCHAIN_ROOT\}\/node-runtime\/node_modules\/node\/bin\/node"/);
    assert.match(source, /export MIRAOS_RUNTIME_TOOLCHAIN_ROOT="\$\{TOOLCHAIN_ROOT\}"/);
    assert.match(source, /export PATH="\$\{TOOLCHAIN_ROOT\}\/python-runtime\/bin:\$\{TOOLCHAIN_ROOT\}\/python-runtime\/python\/bin:\$\{TOOLCHAIN_ROOT\}\/node-runtime\/node_modules\/node\/bin:\$\{TOOLCHAIN_ROOT\}\/node-runtime\/node_modules\/\.bin:\$\{PATH\}"/);
    assert.match(source, /export MIRAOS_RUNTIME_NODE_BIN="\$\{BUNDLED_NODE_BIN\}"/);
    assert.match(source, /"toolchain_id":/);
    assert.match(source, /"bundled_npm_bin":/);
    assert.match(source, /"bundled_npm_version":/);
    assert.match(source, /"bundled_python_bin":/);
    assert.match(source, /"bundled_python_version":/);
    assert.match(source, /"bundled_python_target":/);
    assert.equal(/npm install --global --prefix "\$\{NODE_RUNTIME_DIR\}"/.test(source), false);
    assert.equal(/MIRAOS_INSTALL_[A-Z_]+/.test(source), false);

    if (targetPlatform === "linux") {
      assert.match(source, /run_build_runtime_root\(\) \{/);
      assert.match(source, /local max_attempts=3/);
      assert.match(source, /runtime root assembly failed on attempt \$\{attempt\}\/\$\{max_attempts\}; retrying/);
      assert.match(source, /run_build_runtime_root/);
    }
  });
}

test("package_windows_runtime.mjs writes launchers that use the bundled node runtime and stages Python", async () => {
  const source = await readFile(windowsPackagerPath, "utf8");
  const launcherSource = buildWindowsRuntimeLauncherSource();
  const cmdLauncherSource = buildWindowsRuntimeCmdLauncherSource();

  assert.match(source, /import \{ stagePythonRuntime \} from "\.\/stage_python_runtime\.mjs";/);
  // Same floor rule as the POSIX packagers: the Windows pin must satisfy the
  // bundled npm's engines range (>= 24.15.0), not one frozen literal.
  const windowsNodePin = source.match(
    /const DEFAULT_RUNTIME_NODE_VERSION = "(\d+)\.(\d+)\.(\d+)";/,
  );
  assert.ok(windowsNodePin, "windows packager must pin a runtime Node version");
  assert.equal(Number(windowsNodePin[1]), 24);
  assert.ok(
    Number(windowsNodePin[2]) >= 15,
    `windows runtime Node must be >= 24.15.0 for npm 12 (got ${windowsNodePin[1]}.${windowsNodePin[2]})`,
  );
  assert.match(source, /function isNodeScriptPath/);
  assert.match(source, /if \(envExecPath && existsSync\(envExecPath\) && isNodeScriptPath\(envExecPath\)\)/);
  assert.match(source, /const buildNodeRuntimeDir = path\.join\(stagingRoot, "build-node-runtime"\);/);
  assert.match(source, /MIRAOS_RUNTIME_BUILD_NPM_CLI: buildNpmCli/);
  assert.match(source, /runNpm\(\["install", "--prefix", buildNodeRuntimeDir, `node@\$\{nodeVersion\}`, `npm@\$\{npmVersion\}`\]/);
  assert.match(source, /cpSync\(buildNodeRuntimeDir, nodeRuntimeDir, \{ recursive: true, dereference: true \}\)/);
  assert.match(source, /stageWindowsNodeCommandLaunchers\(outputRoot\);\s*prunePackagedTree\(nodeRuntimeDir, "windows"\)/);
  assert.match(source, /const pythonStageResult = await stagePythonRuntime\(outputRoot, "windows"\);/);
  assert.match(source, /bundled_npm_bin: Boolean\(bundledNpmBin\)/);
  assert.match(source, /bundled_npm_version: skipNodeDeps \? null : npmVersion/);
  assert.match(source, /bundled_python_bin: Boolean\(bundledPythonBin\)/);
  assert.match(source, /bundled_python_version: pythonStageResult\.bundledPythonVersion/);
  assert.match(source, /bundled_python_target: pythonStageResult\.bundledPythonTarget/);
  assert.match(source, /toolchain_id: toolchainId/);
  assert.match(launcherSource, /startWindowsRuntime/);
  assert.match(launcherSource, /process\.exit/);
  assert.match(cmdLauncherSource, /MIRAOS_RUNTIME_TOOLCHAIN_ROOT/);
  assert.match(cmdLauncherSource, /node-runtime\\bin\\node\.exe/);
  assert.match(cmdLauncherSource, /sandbox-runtime\.mjs/);
});

test("build_runtime_root stages package-local scripts before dependency installs", async () => {
  const source = await readFile(buildRuntimeRootPath, "utf8");

  assert.match(source, /const STAGED_TRUSTED_DEPENDENCIES = \[\s*"agent-desktop"/);
  assert.match(
    source,
    /copyIfPresent\(path\.join\(repoRoot, "shared"\), path\.join\(outputRoot, "\.\.", "shared"\)\);/,
  );
  assert.match(
    source,
    /copyIfPresent\(path\.join\(packageDir, "scripts"\), path\.join\(targetDir, "scripts"\)\);/,
  );
  assert.match(source, /function runPackageManagerCommand/);
  assert.match(source, /if \(process\.platform === "win32"\) \{\s*runNpmCommand\(args, options\);/);
  assert.match(source, /runPackageManagerCommand\(\["install"\], \{ cwd: targetDir \}\);/);
  assert.match(
    source,
    /process\.platform === "win32" \? \["install", "--omit=dev"\] : \["install", "--production"\]/,
  );
});

test("package_macos_runtime cache key includes shared contract inputs", async () => {
  const source = await readFile(macosPackagerPath, "utf8");

  assert.match(source, /"\$\{REPO_ROOT\}\/shared"/);
});

test("startWindowsRuntime prefers the packaged node-runtime bin layout on Windows bundles", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "miraos-runtime-bootstrap-"));
  const originalCwd = process.cwd();
  const originalEnv = { ...process.env };

  try {
    const bundleRoot = path.join(tempRoot, "bundle");
    const nodeBinPath = path.join(bundleRoot, "node-runtime", "bin", "node.exe");
    const runtimeEntryPath = path.join(bundleRoot, "runtime", "api-server", "dist", "index.mjs");
    const sandboxRoot = path.join(tempRoot, "sandbox");
    const outputPath = path.join(tempRoot, "child-runtime.json");

    await mkdir(path.dirname(nodeBinPath), { recursive: true });
    await mkdir(path.dirname(runtimeEntryPath), { recursive: true });
    await copyFile(process.execPath, nodeBinPath);
    await chmod(nodeBinPath, 0o755);
    await writeFile(
      runtimeEntryPath,
      [
        'import { writeFileSync } from "node:fs";',
        "",
        "writeFileSync(",
        "  process.env.MIRAOS_TEST_OUTPUT,",
        "  JSON.stringify({",
        "    execPath: process.execPath,",
        "    runtimeNodeBin: process.env.MIRAOS_RUNTIME_NODE_BIN",
        "  }),",
        '  "utf8"',
        ");"
      ].join("\n"),
      "utf8"
    );

    delete process.env.MIRAOS_RUNTIME_NODE_BIN;
    delete process.env.MIRAOS_RUNTIME_TOOLCHAIN_ROOT;
    delete process.env.MIRAOS_RUNTIME_APP_ROOT;
    delete process.env.HB_SANDBOX_ROOT;
    delete process.env.MEMORY_ROOT_DIR;
    delete process.env.STATE_ROOT_DIR;
    process.env.MIRAOS_TEST_OUTPUT = outputPath;
    process.env.HB_SANDBOX_ROOT = sandboxRoot;

    const exitCode = await startWindowsRuntime([], { bundleRoot });
    assert.equal(exitCode, 0);

    const childResult = JSON.parse(await readFile(outputPath, "utf8"));
    assert.equal(childResult.runtimeNodeBin, nodeBinPath);
    assert.equal(childResult.execPath, nodeBinPath);
  } finally {
    process.chdir(originalCwd);
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
    await rm(tempRoot, { recursive: true, force: true });
  }
});

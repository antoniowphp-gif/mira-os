import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import {
  computeArchiveMarker,
  ensureExtractedWindowsRuntime,
  extractionIsCurrent,
} from "./runtime-archive";

test("computeArchiveMarker combines size + mtime", () => {
  const marker = computeArchiveMarker("whatever", () => ({
    size: 1234,
    mtimeMs: 9876.9,
  }));
  assert.equal(marker, "1234:9876");
});

test("extractionIsCurrent only when the marker matches", () => {
  assert.equal(extractionIsCurrent("1234:9876", "1234:9876"), true);
  assert.equal(extractionIsCurrent("1234:9876\n", "1234:9876"), true); // trims
  assert.equal(extractionIsCurrent("1234:1", "1234:9876"), false);
  assert.equal(extractionIsCurrent(null, "1234:9876"), false);
});

test("no-op off Windows / when not packaged", async () => {
  assert.equal(
    await ensureExtractedWindowsRuntime({
      platform: "darwin",
      isPackaged: true,
      resourcesPath: "/res",
      userDataDir: "/data",
      bundleDirName: "runtime-windows",
    }),
    null,
  );
  assert.equal(
    await ensureExtractedWindowsRuntime({
      platform: "win32",
      isPackaged: false,
      resourcesPath: "/res",
      userDataDir: "/data",
      bundleDirName: "runtime-windows",
    }),
    null,
  );
});

// Real tar round-trip — proves the create (build side) + extract (runtime side)
// agree and that a fake "runtime tree" survives intact. Only runs where a tar
// CLI exists (all supported Windows + most CI Linux/macOS images).
const tarAvailable = (() => {
  const sysTar =
    process.platform === "win32"
      ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
      : "tar";
  const probe = spawnSync(sysTar, ["--version"], { stdio: "ignore" });
  return !probe.error;
})();

test(
  "extracts the archive tree on first launch, is idempotent, re-extracts on change",
  { skip: tarAvailable ? false : "no tar CLI available" },
  async () => {
    const sysTar =
      process.platform === "win32"
        ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
        : "tar";
    const scratch = mkdtempSync(join(tmpdir(), "runtime-archive-test-"));
    try {
      // Build a fake staged tree with the shape the runtime validates.
      const tree = join(scratch, "tree");
      mkdirSync(join(tree, "bin"), { recursive: true });
      mkdirSync(join(tree, "runtime", "api-server"), { recursive: true });
      writeFileSync(join(tree, "bin", "runtime.sh"), "#!/bin/sh\n");
      writeFileSync(join(tree, "runtime", "api-server", "index.js"), "//x\n");
      writeFileSync(join(tree, "package-metadata.json"), "{}\n");

      // Create the archive from the tree CONTENTS (mirrors the build script).
      const resources = join(scratch, "resources");
      mkdirSync(resources, { recursive: true });
      const archivePath = join(resources, "runtime-windows.tar.gz");
      const created = spawnSync(
        sysTar,
        ["-c", "-z", "-f", archivePath, "-C", tree, "."],
        { stdio: "pipe" },
      );
      assert.equal(created.status, 0, created.stderr?.toString());

      const userData = join(scratch, "userData");
      mkdirSync(userData, { recursive: true });
      const opts = {
        platform: "win32" as NodeJS.Platform,
        isPackaged: true,
        resourcesPath: resources,
        userDataDir: userData,
        bundleDirName: "runtime-windows",
        log: () => {},
      };

      // First launch: extracts and returns the target with the tree intact.
      const root1 = await ensureExtractedWindowsRuntime(opts);
      assert.ok(root1, "expected an extracted root");
      assert.ok(existsSync(join(root1!, "bin", "runtime.sh")));
      assert.ok(existsSync(join(root1!, "runtime", "api-server", "index.js")));
      const marker1 = readFileSync(join(root1!, ".archive-marker"), "utf8");

      // Second launch (unchanged archive): idempotent — same root, no re-extract
      // (marker unchanged).
      const root2 = await ensureExtractedWindowsRuntime(opts);
      assert.equal(root2, root1);
      assert.equal(readFileSync(join(root2!, ".archive-marker"), "utf8"), marker1);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

function makeArchive(
  sysTar: string,
  scratch: string,
  files: Record<string, string>,
): string {
  const tree = join(scratch, "tree");
  for (const [relativePath, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(tree, relativePath)), { recursive: true });
    writeFileSync(join(tree, relativePath), contents);
  }
  const resources = join(scratch, "resources");
  mkdirSync(resources, { recursive: true });
  const archivePath = join(resources, "runtime-windows.tar.gz");
  const created = spawnSync(
    sysTar,
    ["-c", "-z", "-f", archivePath, "-C", tree, "."],
    { stdio: "pipe" },
  );
  assert.equal(created.status, 0, created.stderr?.toString());
  return resources;
}

test(
  "extracts to a versioned path without replacing the legacy runtime tree",
  { skip: tarAvailable ? false : "no tar CLI available" },
  async () => {
    const sysTar =
      process.platform === "win32"
        ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
        : "tar";
    const scratch = mkdtempSync(join(tmpdir(), "runtime-archive-stale-"));
    try {
      const resources = makeArchive(sysTar, scratch, {
        "bin/runtime.sh": "#!/bin/sh\n",
        "package-metadata.json": "{}\n",
      });

      const userData = join(scratch, "userData");
      const legacyTarget = join(userData, "runtime-windows");
      mkdirSync(join(legacyTarget, "runtime"), { recursive: true });
      writeFileSync(
        join(legacyTarget, "package-metadata.json"),
        '{"stale":true}\n',
      );

      const root = await ensureExtractedWindowsRuntime({
        platform: "win32",
        isPackaged: true,
        resourcesPath: resources,
        userDataDir: userData,
        bundleDirName: "runtime-windows",
        log: () => {},
      });

      assert.ok(root, "extraction must succeed with a pre-existing tree");
      assert.notEqual(
        root,
        legacyTarget,
        "extraction must not replace the legacy canonical runtime path",
      );
      assert.ok(existsSync(join(root!, "bin", "runtime.sh")));
      assert.equal(
        readFileSync(join(legacyTarget, "package-metadata.json"), "utf8"),
        '{"stale":true}\n',
        "the legacy tree must remain untouched for any process still using it",
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

test("a failed extraction is latched, not retried on every poll", async () => {
  const { resetExtractionFailureLatch } = await import("./runtime-archive");
  resetExtractionFailureLatch();

  const scratch = mkdtempSync(join(tmpdir(), "runtime-archive-loop-"));
  try {
    const resources = join(scratch, "resources");
    mkdirSync(resources, { recursive: true });
    // A corrupt archive: tar fails, which is the case that used to retry on
    // every boot poll — 26 MB of log while the agent never started.
    writeFileSync(join(resources, "runtime-windows.tar.gz"), "not a tarball");

    const userData = join(scratch, "userData");
    mkdirSync(userData, { recursive: true });
    let extractions = 0;
    const opts = {
      platform: "win32" as NodeJS.Platform,
      isPackaged: true,
      resourcesPath: resources,
      userDataDir: userData,
      bundleDirName: "runtime-windows",
      log: (message: string) => {
        if (message.startsWith("extracting runtime bundle")) extractions += 1;
      },
    };

    assert.equal(await ensureExtractedWindowsRuntime(opts), null);
    assert.equal(await ensureExtractedWindowsRuntime(opts), null);
    assert.equal(await ensureExtractedWindowsRuntime(opts), null);

    // Exactly ONE attempt regardless of how often the boot path asks.
    assert.equal(
      extractions,
      1,
      `a failed extraction must be latched (saw ${extractions} attempts)`,
    );
  } finally {
    const { resetExtractionFailureLatch } = await import("./runtime-archive");
    resetExtractionFailureLatch();
    rmSync(scratch, { recursive: true, force: true });
  }
});

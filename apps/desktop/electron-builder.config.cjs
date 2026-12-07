const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function resolveRuntimePlatform() {
  const explicitPlatform = (process.env.MIRAOS_RUNTIME_PLATFORM || "").trim().toLowerCase();
  if (explicitPlatform) {
    switch (explicitPlatform) {
      case "macos":
      case "linux":
      case "windows":
        return explicitPlatform;
      default:
        throw new Error(`Unsupported MIRAOS_RUNTIME_PLATFORM: ${explicitPlatform}`);
    }
  }

  switch (process.platform) {
    case "darwin":
      return "macos";
    case "linux":
      return "linux";
    case "win32":
      return "windows";
    default:
      throw new Error(`Unsupported host platform: ${process.platform}`);
  }
}

const runtimePlatform = resolveRuntimePlatform();
const runtimeBundleDir = `runtime-${runtimePlatform}`;
const runtimeBundlePath = path.join(__dirname, "out", runtimeBundleDir);
// Windows-only: ship the runtime as ONE archive the app extracts on first
// launch, instead of ~41k loose files NSIS writes (and Defender scans)
// individually — the cause of the multi-minute install. macOS/Linux copy the
// app bundle wholesale, so they keep the loose tree. MIRAOS_RUNTIME_NO_ARCHIVE
// reverts Windows to the tree too (escape hatch). Kept in sync with
// scripts/archive-runtime-bundle.mjs + electron/runtime-archive.ts.
const runtimeArchiveBasename = "runtime-windows.tar.gz";
const runtimeArchivePath = path.join(__dirname, "out", runtimeArchiveBasename);
const runtimeArchiveEnabled =
  runtimePlatform === "windows" &&
  !["1", "true", "yes", "on"].includes(
    (process.env.MIRAOS_RUNTIME_NO_ARCHIVE || "").trim().toLowerCase(),
  );
// Where in-app updates are published and read from.
//
// Overridable by env so a fork can point at ITS OWN releases without editing this
// file: an update that resolves against the upstream repo would try to install
// upstream builds into this fork.
//
// `MIRAOS_RELEASES_REPO` holds the canonical `owner/repo` form (the CI already
// sets it that way). The split `MIRAOS_RELEASES_OWNER` / `..._REPO_NAME` pair is
// also accepted for local builds, and wins when both are present.
function resolveGithubReleasesTarget() {
  const ownerOverride = readEnv("MIRAOS_RELEASES_OWNER");
  const repoNameOverride = readEnv("MIRAOS_RELEASES_REPO_NAME");
  if (ownerOverride && repoNameOverride) {
    return { owner: ownerOverride, repo: repoNameOverride };
  }
  const combined = readEnv("MIRAOS_RELEASES_REPO");
  // `owner/repo` only. A bare name (used by older local scripts) is not enough to
  // identify a target, so it falls through to the default repo.
  if (combined.includes("/")) {
    const [owner, repo] = combined.split("/").slice(0, 2).map((part) => part.trim());
    if (owner && repo) {
      return { owner, repo };
    }
  }
  return { owner: "antoniowphp-gif", repo: "MiraOS-releases" };
}

const githubReleasesTarget = resolveGithubReleasesTarget();
const githubReleasesOwner = githubReleasesTarget.owner;
const githubReleasesRepo = githubReleasesTarget.repo;

function readEnv(name) {
  return (process.env[name] || "").trim();
}

const windowsCertificateSigningConfigured = Boolean(
  readEnv("WIN_CSC_LINK") || readEnv("CSC_LINK"),
);
const windowsAzureSigningEnv = {
  publisherName: "WINDOWS_SIGNING_PUBLISHER_NAME",
  endpoint: "WINDOWS_SIGNING_ENDPOINT",
  certificateProfileName: "WINDOWS_SIGNING_CERTIFICATE_PROFILE_NAME",
  codeSigningAccountName: "WINDOWS_SIGNING_ACCOUNT_NAME"
};
const windowsAzureSigningConfig = Object.fromEntries(
  Object.entries(windowsAzureSigningEnv).map(([key, envName]) => [
    key,
    readEnv(envName)
  ])
);
const windowsAzureSigningConfigured = Object.values(
  windowsAzureSigningConfig
).some(Boolean);
const missingWindowsAzureSigningEnv = Object.entries(windowsAzureSigningConfig)
  .filter(([, value]) => !value)
  .map(([key]) => windowsAzureSigningEnv[key]);

if (windowsAzureSigningConfigured && missingWindowsAzureSigningEnv.length > 0) {
  throw new Error(
    `Incomplete Windows Azure Trusted Signing configuration. Missing: ${missingWindowsAzureSigningEnv.join(", ")}`
  );
}

if (windowsAzureSigningConfigured && windowsCertificateSigningConfigured) {
  throw new Error(
    "Configure either Azure Trusted Signing or CSC_LINK/WIN_CSC_LINK Windows certificate signing, not both."
  );
}

const windowsSigningConfigured =
  windowsAzureSigningConfigured || windowsCertificateSigningConfigured;
const configuredReleaseChannel = (
  process.env.MIRAOS_RELEASE_CHANNEL || ""
).trim().toLowerCase();
const configuredAppUpdatesEnabled = readEnv("MIRAOS_ENABLE_APP_UPDATES").toLowerCase();

function resolveReleaseChannel() {
  if (!configuredReleaseChannel || configuredReleaseChannel === "latest") {
    return "latest";
  }
  if (configuredReleaseChannel === "beta") {
    return "beta";
  }
  throw new Error(
    `Unsupported MIRAOS_RELEASE_CHANNEL: ${configuredReleaseChannel}`,
  );
}

const releaseChannel = resolveReleaseChannel();

function shouldEnableAppUpdates() {
  if (["1", "true", "yes", "on"].includes(configuredAppUpdatesEnabled)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(configuredAppUpdatesEnabled)) {
    return false;
  }
  return true;
}

const appUpdatesEnabled = shouldEnableAppUpdates();
const configuredAppUpdateConfigBehavior = (
  process.env.MIRAOS_WRITE_APP_UPDATE_CONFIG || ""
).trim().toLowerCase();
function shouldWriteAppUpdateConfig() {
  if (!configuredAppUpdateConfigBehavior) {
    return appUpdatesEnabled;
  }
  if (["1", "true", "yes", "on"].includes(configuredAppUpdateConfigBehavior)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(configuredAppUpdateConfigBehavior)) {
    return false;
  }
  throw new Error(
    `Unsupported MIRAOS_WRITE_APP_UPDATE_CONFIG: ${configuredAppUpdateConfigBehavior}`,
  );
}
const writeAppUpdateConfigEnabled = shouldWriteAppUpdateConfig();
const macIdentity = (process.env.MIRAOS_MAC_IDENTITY || "").trim();
const extraResources = [
  {
    from: "resources/icon.png",
    to: "icon.png"
  },
  {
    // Handed to the fingerprint engine to re-icon the Camoufox.app bundle so a
    // launched profile shows the MiraOS icon (see fingerprintBrandIconPath).
    from: "resources/icon.icns",
    to: "icon.icns"
  },
  {
    from: "electron/blank-templates",
    to: "blank-templates"
  },
  {
    from: "electron/default-skills",
    to: "default-skills"
  },
  {
    from: "resources/miraStatusTemplate.png",
    to: "miraStatusTemplate.png"
  },
  {
    from: "resources/miraStatusTemplate@2x.png",
    to: "miraStatusTemplate@2x.png"
  },
  {
    from: "out/miraos-config.json",
    to: "miraos-config.json"
  },
  {
    // Bundled api-anything package (staged by scripts/stage-api-anything.mjs):
    // electron/main.ts launches <resources>/api-anything/node_modules/api-anything
    // /dist/cli.js with ELECTRON_RUN_AS_NODE, so no system Node/npm is needed.
    // NOTE: `from` is the staged node_modules itself, not `out/api-anything`.
    // electron-builder's copy filter always rejects a mapping whose source root
    // contains a top-level `node_modules` entry (fileMatcher/util/filter.js
    // returns false for relative === "node_modules"), so pointing at the parent
    // silently ships nothing.
    from: "out/api-anything/node_modules",
    to: "api-anything/node_modules"
  },
  runtimeArchiveEnabled
    ? {
        from: runtimeArchivePath,
        to: runtimeArchiveBasename
      }
    : {
        from: runtimeBundlePath,
        to: runtimeBundleDir,
        filter: [
          "bin/**/*",
          "node-runtime/**/*",
          "package-metadata.json",
          "python-runtime/**/*",
          "runtime/**/*"
        ]
      }
];

module.exports = {
  appId: "com.miraos.workspace",
  productName: "MiraOS",
  ...(appUpdatesEnabled ? { generateUpdatesFilesForAllChannels: true } : {}),
  directories: {
    output: "out/release"
  },
  // NOTE: production node_modules are deliberately NOT listed here. tsup leaves
  // package.json dependencies external, so main.cjs requires them at runtime
  // (dotenv, archiver, yaml, better-sqlite3, ...); electron-builder copies that
  // dependency tree itself, but ONLY while `areNodeModulesHandledExternally` is
  // false. Returning false from `beforeBuild` flips that flag and silently drops
  // node_modules altogether — a `files` entry cannot bring them back, because
  // the main walk always injects `!**/node_modules/**`. That is what shipped
  // builds dying on first launch with `Cannot find module 'dotenv'`. So: never
  // use beforeBuild here; skip electron-builder's rebuild with `npmRebuild` and
  // do the allowlisted native rebuild in `beforePack` (before files are copied).
  files: ["out/dist/**/*", "out/dist-electron/**/*", "package.json"],
  npmRebuild: false,
  // Native addons cannot be loaded from inside an asar archive.
  asarUnpack: [
    "node_modules/**/*.node",
    "node_modules/better-sqlite3/**",
    "node_modules/sharp/**",
    "node_modules/@img/**"
  ],
  extraResources,
  asar: true,
  protocols: [
    {
      name: "MiraOS Auth Callback",
      schemes: [
        "ai.miraos.app"
      ]
    }
  ],
  icon: "resources/icon.png",
  mac: {
    icon: "resources/icon.icns",
    category: "public.app-category.developer-tools",
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: "resources/entitlements.mac.plist",
    entitlementsInherit: "resources/entitlements.mac.plist",
    // identity:null in electron-builder means "skip signing" — only set the key when an explicit value is provided.
    ...(macIdentity ? { identity: macIdentity } : {})
  },
  dmg: {
    artifactName: "MiraOS-macos-${arch}.dmg",
    // electron-builder delegates DMG packing to a vendored Python `dmgbuild`,
    // which sizes the image itself: 128MB base + sum(roundup(fileSize, 4096)),
    // then `str(total / 1000) + "K"` — bytes divided by 1000 but labelled K
    // (=1024), i.e. ~2.4% headroom. HFS+ metadata (catalog/extents B-trees,
    // journal, xattrs that lstat never counted) eats that, and the copy is
    // `subprocess.call(["/usr/bin/ditto", ...])` with the exit code DISCARDED
    // — so an ENOSPC mid-copy silently yields a DMG missing files while
    // electron-builder still reports success. That shipped MiraOS-2026.608.2
    // and blocked MiraOS-2026.815.1, both times dropping the ~200MB
    // `Electron Framework` binary (Intel first: the x64 payload runs ~15%
    // larger than arm64, so it crosses the line first).
    // `shrink` defaults to true and dmgbuild resizes to minimum after copying,
    // so the oversize costs nothing in the published artifact.
    size: "4g"
  },
  ...(appUpdatesEnabled
    ? {
        publish: [
          {
            provider: "github",
            owner: githubReleasesOwner,
            repo: githubReleasesRepo,
            ...(releaseChannel === "beta" ? { channel: releaseChannel } : {})
          }
        ]
      }
    : {}),
  win: {
    icon: "resources/icon.ico",
    // NOTE: do NOT tie this to signing availability. `signAndEditExecutable`
    // gates BOTH code signing AND stamping the icon/version resource onto
    // MiraOS.exe, so without a certificate the binary kept Electron's stock
    // icon — the installer and the taskbar showed the Electron logo.
    // `signExecutable` skips only the signature, leaving the resource edit in
    // place, which is what an unsigned local build wants.
    signExecutable: windowsSigningConfigured,
    ...(windowsAzureSigningConfigured
      ? {
          azureSignOptions: windowsAzureSigningConfig
        }
      : {}),
    target: [
      {
        target: "nsis",
        arch: [
          "x64"
        ]
      }
    ]
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true
  },
  linux: {
    icon: "resources/icon.png",
    category: "Development",
    // Required by electron-builder for the .deb package (it reads the author
    // email from package.json otherwise, which this app does not set).
    maintainer: "MiraOS <dev@miraos.ai>",
    // AppImage is the auto-update artifact (runs on any distro without a package
    // manager); .deb is produced alongside it for install-based desktops. The
    // update manifest is driven by the AppImage.
    target: [
      {
        target: "AppImage",
        arch: ["x64"]
      },
      {
        target: "deb",
        arch: ["x64"]
      }
    ],
    // AppImage keeps the version in the filename so testers can tell builds
    // apart; the update manifest expects a STABLE name, so both are produced
    // (the CI copies this to the stable name for publishing, like Windows).
    artifactName: "MiraOS-${version}-${arch}.${ext}",
    desktop: {
      // `entry` is the .desktop file's key/value map. `StartupWMClass` groups the
      // window under the launcher icon instead of a second unnamed dock entry.
      entry: {
        StartupWMClass: "miraos-local"
      }
    }
  },
  // electron-builder's own rebuild (skipped via `npmRebuild: false`) walks EVERY
  // native addon it can reach, including optional ones. That drags in
  // `cpu-features`, a purely optional ssh2 dependency (required inside a
  // try/catch to tune cipher throughput) whose published tarball is missing
  // `buildcheck.gypi` — so `gyp` aborts with "buildcheck.gypi not found" and the
  // whole packaging step dies. Leaving it unbuilt is correct: ssh2 falls back to
  // pure JS. This allowlist (mirrors scripts/rebuild-native.mjs) rebuilds only
  // what actually needs the Electron ABI. It runs in `beforePack`, which is
  // still ahead of the file copy, so the copied .node files are the rebuilt
  // ones — and unlike `beforeBuild` it does not mark node_modules as externally
  // handled (see the `files` note above).
  async beforePack(context) {
    const { rebuild } = await import("@electron/rebuild");
    const packageDirNames = ["better-sqlite3", "node-mac-permissions"];
    const nativeModules = packageDirNames.filter((name) => {
      try {
        require.resolve(`${name}/package.json`, { paths: [__dirname] });
        return true;
      } catch {
        return false;
      }
    });
    if (nativeModules.length > 0) {
      await rebuild({
        buildPath: __dirname,
        electronVersion: require("electron/package.json").version,
        arch: context.arch === 1 ? "x64" : context.arch === 4 ? "arm64" : process.arch,
        onlyModules: nativeModules,
        force: true
      });
    }
    if (!fs.existsSync(runtimeBundlePath)) {
      throw new Error(
        `Missing staged runtime bundle at ${runtimeBundlePath}. Run the matching prepare:runtime command before packaging.`
      );
    }
    if (runtimeArchiveEnabled && !fs.existsSync(runtimeArchivePath)) {
      throw new Error(
        `Missing runtime archive at ${runtimeArchivePath}. prepare:runtime:windows builds it; set MIRAOS_RUNTIME_NO_ARCHIVE=1 to ship the loose tree instead.`
      );
    }
  },
  afterPack: async (context) => {
    if (context.electronPlatformName !== "darwin") {
      return;
    }
    if (!writeAppUpdateConfigEnabled) {
      return;
    }
    const { writeAppUpdateConfig } = await import(
      pathToFileURL(
        path.join(__dirname, "scripts", "write-app-update-config.mjs")
      ).href
    );
    const appBundlePath = path.join(
      context.appOutDir,
      `${context.packager.appInfo.productFilename}.app`
    );
    await writeAppUpdateConfig(appBundlePath);
  }
};

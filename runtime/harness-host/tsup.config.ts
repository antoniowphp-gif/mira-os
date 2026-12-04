import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  outDir: "dist",
  clean: true,
  splitting: false,
  platform: "node",
  target: "node20",
  sourcemap: true,
  dts: true,
  // Bundle ssh2 INTO the harness. The staged runtime ships its own node_modules,
  // installed from its own lockfile — a new external dependency here would
  // resolve at build time and fail on a user's machine with MODULE_NOT_FOUND.
  // `noExternal` keeps the SSH transport self-contained.
  //
  // ssh2's two native addons (sshcrypto, cpu-features) are both REQUIRED inside
  // a try/catch and are pure accelerators: ssh2 falls back to Node's crypto and
  // skips CPU feature detection when they are absent. Marking them external
  // keeps esbuild from trying to resolve a .node binary that has not been built
  // for this platform; the runtime behaves identically either way.
  noExternal: ["ssh2"],
  external: ["cpu-features", "./crypto/build/Release/sshcrypto.node"],
  esbuildOptions(options) {
    options.banner = options.banner ?? {};
    // The output is ESM, but bundled CJS dependencies (ssh2 and its deps) still
    // reference the CJS globals `require`, `__dirname` and `__filename`. Without
    // shims the first `require("ssh2")` throws
    // `ReferenceError: __dirname is not defined` and takes the whole harness
    // down — the agent then falls back to "spawn" and every run fails.
    options.banner.js = [
      'import { createRequire as __miraosCreateRequire } from "node:module";',
      'import { fileURLToPath as __miraosFileURLToPath } from "node:url";',
      'import { dirname as __miraosDirname } from "node:path";',
      "const require = __miraosCreateRequire(import.meta.url);",
      "const __filename = __miraosFileURLToPath(import.meta.url);",
      "const __dirname = __miraosDirname(__filename);",
      options.banner.js ?? "",
    ]
      .filter((part) => part.length > 0)
      .join("\n");
  },
  outExtension() {
    return {
      js: ".mjs"
    };
  }
});

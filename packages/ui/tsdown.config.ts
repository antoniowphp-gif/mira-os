import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { defineConfig } from "tsdown";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm", "cjs"],
  outExtensions: ({ format }) => ({
    js: format === "cjs" ? ".cjs" : ".js",
    dts: format === "cjs" ? ".d.cts" : ".d.ts",
  }),
  dts: { resolve: true },
  clean: true,
  target: "es2022",
  deps: {
    neverBundle: ["react", "react-dom"],
  },
  hooks: {
    "build:done": () => {
      // 1. Ship the raw tokens next to the JS output so a consumer that
      //    wants CSS variables without the baked-in utility set can
      //    `import "@miraos/ui/tokens.css"` (or `/themes/miraos.css`)
      //    directly. This is the escape hatch — the recommended path is
      //    the single `@miraos/ui/styles.css` import below.
      mkdirSync(path.join(here, "dist", "themes"), { recursive: true });
      cpSync(
        path.join(here, "src", "tokens", "tokens.css"),
        path.join(here, "dist", "tokens.css"),
      );
      cpSync(
        path.join(here, "src", "tokens", "themes", "miraos.css"),
        path.join(here, "dist", "themes", "miraos.css"),
      );

      // 2. Run Tailwind on src/styles.css to emit a single dist/styles.css
      //    with every utility class the primitives + layouts use already
      //    compiled — so consumers don't need to add @miraos/ui to their
      //    own Tailwind `@source` list.
      // Spawn the CLI through Node rather than its bin shim: Windows refuses
      // to CreateProcess a `.cmd` without a shell (EINVAL) and cannot resolve
      // the extensionless `bunx` at all (ENOENT).
      execFileSync(
        process.execPath,
        [
          require.resolve("@tailwindcss/cli/package.json")
            .replace(/package\.json$/, "dist/index.mjs"),
          "--input",
          path.join(here, "src", "styles.css"),
          "--output",
          path.join(here, "dist", "styles.css"),
        ],
        { stdio: "inherit", cwd: here },
      );
    },
  },
});

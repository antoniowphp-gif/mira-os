#!/usr/bin/env node
// Regenerates the checked-in api-anything site catalog for the desktop UI.
//
// Source of truth: the api-anything repository's bundled site specs
// (`sites/<name>.json`). We read them from a local checkout (vendor/api-anything,
// the clone of https://github.com/goodnight000/api-anything) or from the npm
// package when it is installed, then emit a SMALL generated module: the desktop
// only needs display metadata + operation names, never the request/response
// recipes (those stay in the package the runtime ships).
//
// Usage: node scripts/generate-api-anything-catalog.mjs [--check]
//   --check  fail when the generated file would change (CI-friendly)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const outFile = path.join(
  repoRoot,
  "apps/desktop/src/lib/apiAnythingCatalog.generated.ts",
);

const candidateRoots = [
  path.join(repoRoot, "vendor/api-anything/sites"),
  path.join(repoRoot, "node_modules/api-anything/sites"),
  path.join(repoRoot, "apps/desktop/node_modules/api-anything/sites"),
];

function resolveSitesDir() {
  for (const dir of candidateRoots) {
    if (fs.existsSync(dir)) {
      return dir;
    }
  }
  return null;
}

function readSites(sitesDir) {
  const files = fs
    .readdirSync(sitesDir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  const sites = [];
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(sitesDir, file), "utf-8"));
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) {
      continue;
    }
    const operations = Array.isArray(raw.operations) ? raw.operations : [];
    sites.push({
      name,
      displayName:
        typeof raw.displayName === "string" && raw.displayName.trim()
          ? raw.displayName.trim()
          : name,
      description:
        typeof raw.description === "string" ? raw.description.trim() : "",
      baseUrl: typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "",
      operations: operations
        .map((operation) => {
          const opName =
            typeof operation?.name === "string" ? operation.name.trim() : "";
          if (!opName) {
            return null;
          }
          return { name: opName, readOnly: operation.readOnly !== false };
        })
        .filter(Boolean),
    });
  }
  return sites;
}

function render(sites) {
  const lines = [
    "// GENERATED FILE — do not edit by hand.",
    "// Source: api-anything `sites/*.json`. Regenerate with",
    "//   node scripts/generate-api-anything-catalog.mjs",
    "",
    "export interface ApiAnythingOperation {",
    "\tname: string;",
    "\treadOnly: boolean;",
    "}",
    "",
    "export interface ApiAnythingSite {",
    "\tname: string;",
    "\tdisplayName: string;",
    "\tdescription: string;",
    "\tbaseUrl: string;",
    "\toperations: ApiAnythingOperation[];",
    "}",
    "",
    "export const API_ANYTHING_SITES: ApiAnythingSite[] = [",
  ];
  for (const site of sites) {
    lines.push("\t{");
    lines.push(`\t\tname: ${JSON.stringify(site.name)},`);
    lines.push(`\t\tdisplayName: ${JSON.stringify(site.displayName)},`);
    lines.push(`\t\tdescription: ${JSON.stringify(site.description)},`);
    lines.push(`\t\tbaseUrl: ${JSON.stringify(site.baseUrl)},`);
    lines.push("\t\toperations: [");
    for (const operation of site.operations) {
      lines.push(
        `\t\t\t{ name: ${JSON.stringify(operation.name)}, readOnly: ${operation.readOnly} },`,
      );
    }
    lines.push("\t\t],");
    lines.push("\t},");
  }
  lines.push("];");
  lines.push("");
  return lines.join("\n");
}

const sitesDir = resolveSitesDir();
if (!sitesDir) {
  console.error(
    "generate-api-anything-catalog: no sites directory found. Clone the repo to vendor/api-anything or install api-anything.",
  );
  process.exit(1);
}

const sites = readSites(sitesDir);
if (sites.length === 0) {
  console.error(`generate-api-anything-catalog: no site specs under ${sitesDir}`);
  process.exit(1);
}

const rendered = render(sites);
const check = process.argv.includes("--check");
const current = fs.existsSync(outFile)
  ? fs.readFileSync(outFile, "utf-8")
  : null;

if (check) {
  if (current !== rendered) {
    console.error(
      `generate-api-anything-catalog: ${path.relative(repoRoot, outFile)} is stale; rerun without --check`,
    );
    process.exit(1);
  }
  console.log("api-anything catalog up to date");
} else if (current === rendered) {
  console.log("api-anything catalog unchanged");
} else {
  fs.writeFileSync(outFile, rendered, "utf-8");
  console.log(
    `wrote ${path.relative(repoRoot, outFile)} (${sites.length} sites, ${sites.reduce(
      (sum, site) => sum + site.operations.length,
      0,
    )} operations)`,
  );
}

import { readFileSync } from "node:fs";

const path = `${process.env.APPDATA}\\miraos-local-dev\\sandbox-host\\state\\runtime-config.json`;
const doc = JSON.parse(readFileSync(path, "utf8"));

console.log("top-level keys:", Object.keys(doc).join(", "));
console.log("runtime:", JSON.stringify(doc.runtime ?? {}));
console.log("capabilities keys:", Object.keys(doc.capabilities ?? {}).join(", "));

const providers = doc.providers;
console.log("\nproviders type:", Array.isArray(providers) ? "array" : typeof providers);
if (providers && typeof providers === "object") {
  for (const [id, p] of Object.entries(providers)) {
    const modelCount = p.models
      ? Array.isArray(p.models)
        ? p.models.length
        : Object.keys(p.models).length
      : 0;
    console.log(
      `  ${id}  kind=${p.kind ?? p.type ?? "?"}  baseUrl=${p.base_url ?? p.baseURL ?? ""}  models=${modelCount}  hasKey=${Boolean(p.api_key ?? p.apiKey)}`,
    );
  }
}

const models = doc.models;
console.log("\nmodels type:", Array.isArray(models) ? `array(${models.length})` : typeof models);
if (models && typeof models === "object" && !Array.isArray(models)) {
  const ids = Object.keys(models);
  console.log(`  object with ${ids.length} keys, first 10: ${ids.slice(0, 10).join(", ")}`);
}
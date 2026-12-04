import fs from "node:fs";

const p =
  process.argv[2] ??
  "C:/Users/Antonio/AppData/Roaming/miraos-local-dev/sandbox-host/state/runtime-config.json";
const doc = JSON.parse(fs.readFileSync(p, "utf8"));

const redact = (value) =>
  typeof value === "string" && value.length > 8
    ? `<redacted:${value.length}>`
    : value ? "<set>" : value;

const providers = doc.providers ?? {};
for (const [id, raw] of Object.entries(providers)) {
  const p2 = raw ?? {};
  const options = p2.options ?? {};
  console.log(
    JSON.stringify({
      id,
      kind: p2.kind ?? p2.type ?? options.kind ?? options.type ?? null,
      base_url: p2.base_url ?? p2.baseURL ?? options.baseURL ?? options.base_url ?? p2.url ?? options.url ?? null,
      api_key: redact(p2.api_key ?? p2.auth_token ?? options.apiKey ?? options.api_key ?? options.authToken ?? options.auth_token),
      keys: Object.keys(p2),
    }),
  );
}
console.log("--- models ---");
console.log(JSON.stringify(doc.models, null, 2));
console.log("--- runtime ---");
console.log(JSON.stringify(doc.runtime, null, 2));
console.log("--- top-level keys ---");
console.log(Object.keys(doc).join(", "));
console.log("auth_token:", redact(doc.auth_token), "default_model:", doc.default_model, "model_proxy_base_url:", doc.model_proxy_base_url ?? null);
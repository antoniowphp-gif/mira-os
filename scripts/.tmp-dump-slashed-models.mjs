import fs from "node:fs";

const p =
  "C:/Users/Antonio/AppData/Roaming/miraos-local-dev/sandbox-host/state/runtime-config.json";
const doc = JSON.parse(fs.readFileSync(p, "utf8"));
const models = doc.models ?? {};

const slashed = Object.entries(models).filter(([, v]) =>
  String(v?.model ?? "").includes("/"),
);
console.log("total models:", Object.keys(models).length);
console.log("models whose model id contains '/':", slashed.length);
for (const [token, v] of slashed.slice(0, 40)) {
  console.log(JSON.stringify({ token, ...v }));
}
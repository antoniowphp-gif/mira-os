import { readFileSync } from "node:fs";

const path = `${process.env.APPDATA}\\miraos-local-dev\\sandbox-host\\state\\runtime-config.json`;
const doc = JSON.parse(readFileSync(path, "utf8"));

const modelKeys = Object.keys(doc.models ?? {});
console.log("models entries:", modelKeys.length);
console.log("first 5 keys:", modelKeys.slice(0, 5));
console.log("token prefixes:", [...new Set(modelKeys.map((k) => k.split("/")[0]))]);
console.log("first model payload:", JSON.stringify(doc.models?.[modelKeys[0]]));
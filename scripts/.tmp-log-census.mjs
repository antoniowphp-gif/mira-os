import { readFileSync } from "node:fs";

const path = "C:\\Users\\Antonio\\AppData\\Roaming\\miraos-local-dev\\runtime.log";
const lines = readFileSync(path, "utf8").trimEnd().split(/\r?\n/);

const MINUTE = 60_000;
const perMinute = new Map();
let streamStarts = [];

for (const line of lines) {
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    continue;
  }
  if (typeof entry?.time !== "number") continue;
  const minute = Math.floor(entry.time / MINUTE);
  if (entry?.req?.url) {
    const row = perMinute.get(minute) ?? { total: 0, agent: 0, other: 0 };
    row.total += 1;
    if (String(entry.req.url).includes("/agent-sessions")) row.agent += 1;
    else row.other += 1;
    perMinute.set(minute, row);
  }
  if (entry?.event === "stream.start" || entry?.msg === "stream started") {
    streamStarts.push(entry.time);
  }
}

const rows = [...perMinute.entries()].sort((a, b) => a[0] - b[0]);
const buckets = new Map();
for (const [, row] of rows) {
  const key = `${row.total} reqs/min (${row.agent} agent-sessions)`;
  buckets.set(key, (buckets.get(key) ?? 0) + 1);
}
console.log("distribution of requests per minute across the log:");
for (const [k, v] of [...buckets.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(v).padStart(4)} minutes : ${k}`);
}
console.log(`\nstream start events: ${streamStarts.length}`);
if (streamStarts.length) {
  console.log("first:", new Date(streamStarts[0]).toISOString());
  console.log("last: ", new Date(streamStarts[streamStarts.length - 1]).toISOString());
}
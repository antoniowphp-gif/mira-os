import fs from "node:fs";

const lock = fs.readFileSync("bun.lock", "utf8");
const re = /^ {4}"(@tiptap\/[^"]+)": \["@tiptap\/[^@"]+@([^"]+)"/gm;
const found = [...lock.matchAll(re)].map((m) => `${m[1]}@${m[2]}`);
console.log(found.join("\n"));
console.log("count", found.length);
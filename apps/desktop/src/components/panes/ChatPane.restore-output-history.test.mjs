import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.join(__dirname, "ChatPane", "index.tsx");

test("chat pane removes terminal failure copy duplicated in restored output", async () => {
  const source = (await readFile(sourcePath, "utf8")).replace(/\r\n/g, "\n");

  assert.match(
    source,
    /const restoredAssistantState = assistantHistoryStateFromOutputEvents\([\s\S]*if \(restoredAssistantState\.segments\) \{\s*nextMessage\.segments = restoredAssistantState\.segments;\s*nextMessage\.text = "";/,
  );
  assert.match(
    source,
    /if \(\s*restoredAssistantState\.failureText &&\s*nextMessage\.text\.trim\(\) === restoredAssistantState\.failureText\.trim\(\)\s*\) \{\s*nextMessage\.text = "";\s*\}/,
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import { harnessDisplayName } from "./harnessMeta";

test("the built-in pi harness is displayed as Mira", () => {
  assert.equal(harnessDisplayName("pi"), "Mira");
  assert.equal(harnessDisplayName(" PI ", "Pi"), "Mira");
});

test("external harnesses keep their display name or fall back to their id", () => {
  assert.equal(harnessDisplayName("claude-code", "Claude Code"), "Claude Code");
  assert.equal(harnessDisplayName("codex"), "codex");
});

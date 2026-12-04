import assert from "node:assert/strict";
import test from "node:test";

import {
  invalidateHarnessAvailabilityCache,
  listHarnessAvailability,
  resolveHarnessAvailabilityWithModels,
} from "./harness-availability.js";

test("listHarnessAvailability covers every registered harness", () => {
  invalidateHarnessAvailabilityCache();
  const ids = listHarnessAvailability().map((entry) => entry.id);
  // pi is the only harness this fork ships: the external CLI harnesses
  // (claude-code, codex) are unregistered, so they never reach the pickers.
  assert.deepEqual(ids, ["pi"]);
  const pi = listHarnessAvailability().find((entry) => entry.id === "pi");
  assert.equal(pi?.available, true);
  assert.equal(pi?.detection, "in-process");
});

test("pi lists the runtime model catalogue rather than a static fallback", () => {
  invalidateHarnessAvailabilityCache();
  const pi = listHarnessAvailability().find((entry) => entry.id === "pi");
  assert.ok(pi, "missing pi");
  // An empty catalogue is the pi/Mira case: the desktop fills the combobox
  // from the runtime catalogue instead.
  assert.deepEqual(pi!.supportedModels, []);
});

test("resolveHarnessAvailabilityWithModels falls back to the static catalogue for unavailable harnesses", async () => {
  invalidateHarnessAvailabilityCache();
  const staticById = new Map(listHarnessAvailability().map((entry) => [entry.id, entry]));
  const resolved = await resolveHarnessAvailabilityWithModels();

  // Same harness set + availability as the sync probe.
  assert.deepEqual(
    resolved.map((e) => ({ id: e.id, available: e.available })),
    [...staticById.values()].map((e) => ({ id: e.id, available: e.available })),
  );

  // Any harness that isn't installed keeps its static fallback models —
  // discovery only runs for available harnesses, so this is deterministic
  // regardless of which CLIs happen to be on PATH.
  for (const entry of resolved) {
    if (!entry.available) {
      assert.deepEqual(
        entry.supportedModels,
        staticById.get(entry.id)?.supportedModels,
        `${entry.id} should keep its static catalogue when unavailable`,
      );
    }
  }
});

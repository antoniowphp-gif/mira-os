import test from "node:test";
import assert from "node:assert/strict";

import {
  RETIRED_RUNTIME_PROVIDER_IDS,
  isRetiredRuntimeProviderId,
  normalizeRuntimeProviderIdKey,
} from "../shared/provider-catalog.js";

test("a retired id is dropped when nothing user-configured claims it", () => {
  assert.equal(isRetiredRuntimeProviderId("openai_direct"), true);
  assert.equal(isRetiredRuntimeProviderId("ollama_local"), true);
});

test("a retired id survives when the document configures it with a base URL", () => {
  const configured = new Set([
    normalizeRuntimeProviderIdKey("OpenAI_Direct"),
  ]);
  assert.equal(isRetiredRuntimeProviderId("openai_direct", configured), false);
  // An unrelated configured provider must not rescue a different retired id.
  assert.equal(isRetiredRuntimeProviderId("minimax", configured), true);
});

test("an unlisted id is never retired, configured or not", () => {
  assert.equal(isRetiredRuntimeProviderId("local"), false);
  assert.equal(
    isRetiredRuntimeProviderId("local", new Set([normalizeRuntimeProviderIdKey("local")])),
    false,
  );
});

test("matching ignores case and surrounding whitespace on the incoming id", () => {
  assert.equal(isRetiredRuntimeProviderId("  OpenAI_Direct  "), true);
});

test("every retired id is already a normalized key", () => {
  for (const id of RETIRED_RUNTIME_PROVIDER_IDS) {
    assert.equal(id, normalizeRuntimeProviderIdKey(id));
  }
});
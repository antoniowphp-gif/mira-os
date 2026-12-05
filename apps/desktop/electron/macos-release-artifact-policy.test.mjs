import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const policyPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  ".github",
  "scripts",
  "macos-release-artifact-policy.mjs",
);

test("macOS artifact availability requires both architectures or neither", async () => {
  let policy;
  try {
    policy = await import(pathToFileURL(policyPath).href);
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND") {
      throw error;
    }
  }

  assert.ok(policy, "the release workflow must define macOS artifact availability");
  assert.equal(policy.macosReleaseArtifactsAvailable("true", "true"), false);
  assert.equal(policy.macosReleaseArtifactsAvailable("false", "false"), true);
  assert.throws(
    () => policy.macosReleaseArtifactsAvailable("true", "false"),
    /both macOS architectures must be skipped or built together/,
  );
  assert.throws(
    () => policy.macosReleaseArtifactsAvailable(undefined, "false"),
    /skip outputs must be either "true" or "false"/,
  );
});

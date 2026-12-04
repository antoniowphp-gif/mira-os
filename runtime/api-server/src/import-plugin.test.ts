import assert from "node:assert/strict";
import { test } from "node:test";

import { pluginIconFromManifest } from "./import-plugin.js";

test("pluginIconFromManifest keeps supported Phosphor glyph ids", () => {
  assert.equal(
    pluginIconFromManifest({ icon: "ph:robot-fill" }),
    "ph:robot-fill",
  );
});

test("pluginIconFromManifest ignores asset paths and unsupported values", () => {
  assert.equal(
    pluginIconFromManifest({ icon: "assets/logo.png" }),
    undefined,
  );
  assert.equal(pluginIconFromManifest({ icon: 42 }), undefined);
});

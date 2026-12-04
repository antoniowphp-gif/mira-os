import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const AUTH_PANEL_PATH = new URL("./AuthPanel.tsx", import.meta.url);

test("auth panel sign-in messaging uses MiraOS sign-in branding", async () => {
  const source = await readFile(AUTH_PANEL_PATH, "utf8");

  assert.match(
    source,
    /Complete the flow on the MiraOS sign-in page\./,
  );
});

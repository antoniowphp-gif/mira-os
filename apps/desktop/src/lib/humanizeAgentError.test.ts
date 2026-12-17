import assert from "node:assert/strict";
import { test } from "node:test";
import { humanizeAgentError } from "./humanizeAgentError";

test("known agent failures use localized desktop headlines", () => {
  const { headline, details } = humanizeAgentError(
    "Request was aborted.",
    (key) => key,
  );

  assert.equal(headline, "chat.errorCancelled");
  assert.equal(details, "Request was aborted.");
});

test("unknown technical failures keep their original details", () => {
  const raw = "vendorxyz: unusual worker exception";
  const { headline, details } = humanizeAgentError(raw, (key) => key);

  assert.equal(headline, "chat.errorGeneric");
  assert.equal(details, raw);
});

test("unknown human-readable failures remain unchanged", () => {
  const raw = "A novel issue occurred.";
  const { headline, details } = humanizeAgentError(raw, (key) => key);

  assert.equal(headline, raw);
  assert.equal(details, "");
});

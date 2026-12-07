import assert from "node:assert/strict";
import test from "node:test";

import {
  API_ANYTHING_SERVER_ID,
  buildApiAnythingInvocation,
  normalizeApiAnythingConfig,
} from "./api-anything";

const on = { enabled: true, sites: [], allowWrites: false, allowLearn: false };

test("normalizeApiAnythingConfig defaults an unknown value to disabled", () => {
  assert.deepEqual(normalizeApiAnythingConfig(null), {
    enabled: false,
    sites: [],
    allowWrites: false,
    allowLearn: false,
  });
  assert.deepEqual(normalizeApiAnythingConfig("nope"), {
    enabled: false,
    sites: [],
    allowWrites: false,
    allowLearn: false,
  });
});

test("normalizeApiAnythingConfig drops invalid + duplicate site ids", () => {
  const config = normalizeApiAnythingConfig({
    enabled: true,
    sites: ["Hacker-News", "hacker-news", "  goodreads ", "", "../etc", 42, null],
    allowWrites: 1,
    allowLearn: "yes",
  });
  assert.deepEqual(config, {
    enabled: true,
    sites: ["hacker-news", "goodreads"],
    allowWrites: false,
    allowLearn: false,
  });
});

test("buildApiAnythingInvocation returns null unless enabled", () => {
  assert.equal(
    buildApiAnythingInvocation({
      execPath: "/opt/MiraOS",
      cliPath: "/res/api-anything/dist/cli.js",
      config: { ...on, enabled: false },
    }),
    null,
  );
});

test("buildApiAnythingInvocation runs the bundled CLI as Node", () => {
  const invocation = buildApiAnythingInvocation({
    execPath: "/opt/MiraOS",
    cliPath: "/res/api-anything/dist/cli.js",
    config: on,
  });
  assert.ok(invocation);
  assert.deepEqual(invocation.command, [
    "/opt/MiraOS",
    "/res/api-anything/dist/cli.js",
    "mcp",
    "--no-learn",
  ]);
  assert.deepEqual(invocation.environment, { ELECTRON_RUN_AS_NODE: "1" });
});

test("buildApiAnythingInvocation maps sites and flags onto the CLI", () => {
  const invocation = buildApiAnythingInvocation({
    execPath: "C:\\MiraOS.exe",
    cliPath: "C:\\res\\cli.js",
    config: {
      enabled: true,
      sites: ["hacker-news", "goodreads"],
      allowWrites: true,
      allowLearn: true,
    },
  });
  assert.ok(invocation);
  assert.deepEqual(invocation.command, [
    "C:\\MiraOS.exe",
    "C:\\res\\cli.js",
    "mcp",
    "--sites",
    "hacker-news,goodreads",
    "--allow-writes",
  ]);
  assert.equal(API_ANYTHING_SERVER_ID, "api-anything");
});

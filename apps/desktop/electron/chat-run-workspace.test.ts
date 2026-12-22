import assert from "node:assert/strict";
import test from "node:test";
import { resolveChatRunWorkspace } from "./chat-run-workspace";

test("local chats never inherit the connected remote workspace", async () => {
  let called = false;
  const origin = { profileKey: "a", workspacePath: "/remote" };
  const resolveRemote = async () => {
    called = true;
    return { profileKey: "a", agentCwd: "/remote" };
  };
  assert.equal(await resolveChatRunWorkspace(false, origin, resolveRemote), null);
  assert.equal(await resolveChatRunWorkspace(undefined, undefined, resolveRemote), null);
  assert.equal(called, false);
  assert.deepEqual(await resolveChatRunWorkspace(true, origin, resolveRemote), { profileKey: "a", agentCwd: "/remote" });
  assert.equal(called, true);
});

test("remote workspace lookup receives the conversation's captured host and folder", async () => {
  const origin = { profileKey: "host-a", workspacePath: "/srv/project-a" };
  let resolvedOrigin: typeof origin | undefined;
  const remote = { profileKey: origin.profileKey, agentCwd: origin.workspacePath };
  const resolved = await resolveChatRunWorkspace(true, origin, async (receivedOrigin) => {
    resolvedOrigin = receivedOrigin;
    return remote;
  });

  assert.equal(resolvedOrigin, origin);
  assert.deepEqual(resolved, remote);
});

test("a missing remote workspace remains missing", async () => {
  assert.equal(await resolveChatRunWorkspace(true, undefined, async () => null), null);
});

test("switching hosts or folders during a send cannot reroute the chat", async () => {
  const resolveRemote = async () => ({ profileKey: "a", agentCwd: "/a" });
  await assert.rejects(resolveChatRunWorkspace(true, undefined, resolveRemote), /does not match/);
  await assert.rejects(resolveChatRunWorkspace(true, { profileKey: "b", workspacePath: "/a" }, resolveRemote), /does not match/);
  await assert.rejects(resolveChatRunWorkspace(true, { profileKey: "a", workspacePath: "/b" }, resolveRemote), /does not match/);
});

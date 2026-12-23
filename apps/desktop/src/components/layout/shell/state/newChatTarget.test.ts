import assert from "node:assert/strict";
import test from "node:test";
import { inferLastChatTarget, resolveNewChatTarget } from "./newChatTarget";
import type { RemoteSshBinding } from "./remoteWorkspace";

const binding: RemoteSshBinding = {
  profileKey: "host-a", label: "A", host: "a", port: 22, username: "user",
  workspacePath: "/a", sessionIds: ["remote-a"],
};

test("new chat follows the last created workspace chat", () => {
  const session = (session_id: string, created_at: string) => ({
    session_id, created_at, parent_session_id: null, created_by: "workspace_user", archived_at: null,
  });
  const local = session("local", "2026-01-02T00:00:00Z");
  const remote = session("remote-a", "2026-01-03T00:00:00Z");
  assert.deepEqual(inferLastChatTarget([local, remote], binding, {}), {
    kind: "remote", profileKey: "host-a", workspacePath: "/a",
  });
  assert.deepEqual(inferLastChatTarget([remote, { ...local, created_at: "2026-01-04T00:00:00Z" }], binding, {}), {
    kind: "local",
  });
  assert.equal(inferLastChatTarget([{ ...remote, parent_session_id: "parent" }], binding, {}), undefined);
});

test("remote defaults require the same connected host and folder", () => {
  const last = { kind: "remote", profileKey: "host-a", workspacePath: "/a" } as const;
  assert.equal(resolveNewChatTarget(undefined, binding, "host-a"), "local");
  assert.equal(resolveNewChatTarget({ kind: "local" }, binding, "host-a"), "local");
  assert.equal(resolveNewChatTarget(last, binding, "host-a"), "remote");
  assert.equal(resolveNewChatTarget(last, binding, null), null);
  assert.equal(resolveNewChatTarget(last, { ...binding, workspacePath: "/b" }, "host-a"), null);
  assert.equal(resolveNewChatTarget(last, { ...binding, profileKey: "host-b" }, "host-b"), null);
});

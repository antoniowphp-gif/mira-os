import assert from "node:assert/strict";
import test from "node:test";
import { createStore } from "jotai/vanilla";

import {
  managedRemoteSshBindingAtom,
  recordRemoteSshSessionAtom,
  remoteSshBindingAtom,
  remoteSshSessionIdsAtom,
  remoteSshSessionOriginsAtom,
  remoteSshWorkspacePathAtom,
  remoteWorkspaceRequestForSession,
  resolveRemoteWorkspacePath,
  type RemoteSshBinding,
} from "./remoteWorkspace";

test("a new General draft stays local while an SSH binding exists", () => {
  assert.equal(
    resolveRemoteWorkspacePath({
      bindingPath: "/srv/app",
      selectedSessionId: null,
      remoteSessionIds: [],
      isRemoteDraft: false,
    }),
    null,
  );
});

test("a host draft and an existing remote session use the SSH workspace", () => {
  assert.equal(
    resolveRemoteWorkspacePath({
      bindingPath: "/srv/app",
      selectedSessionId: null,
      remoteSessionIds: [],
      isRemoteDraft: true,
    }),
    "/srv/app",
  );
  assert.equal(
    resolveRemoteWorkspacePath({
      bindingPath: "/srv/app",
      selectedSessionId: "remote-session",
      remoteSessionIds: ["remote-session"],
      isRemoteDraft: false,
    }),
    "/srv/app",
  );
});

test("an existing local session stays local even if the SSH draft was last active", () => {
  assert.equal(
    resolveRemoteWorkspacePath({
      bindingPath: "/srv/app",
      selectedSessionId: "local-session",
      remoteSessionIds: ["remote-session"],
      isRemoteDraft: true,
    }),
    null,
  );
});

test("a remote target without a selected folder stays local", () => {
  assert.equal(
    resolveRemoteWorkspacePath({
      bindingPath: null,
      selectedSessionId: null,
      remoteSessionIds: [],
      isRemoteDraft: true,
    }),
    null,
  );
});

test("switching roots preserves ownership and restores each chat tree", () => {
  const store = createStore();
  const a: RemoteSshBinding = {
    profileKey: "a", label: "A", host: "a", port: 22, username: "user",
    workspacePath: "/a", sessionIds: ["old-a"],
  };
  const b: RemoteSshBinding = { ...a, profileKey: "b", workspacePath: "/b", sessionIds: [] };
  store.set(remoteSshBindingAtom, a);
  store.set(managedRemoteSshBindingAtom, b);
  assert.deepEqual(store.get(remoteSshSessionIdsAtom), []);
  assert.deepEqual(store.get(remoteSshSessionOriginsAtom)["old-a"], {
    profileKey: "a", workspacePath: "/a",
  });
  store.set(recordRemoteSshSessionAtom, { sessionId: "late-a", profileKey: "a", workspacePath: "/a" });
  assert.deepEqual(store.get(remoteSshSessionIdsAtom), []);
  store.set(recordRemoteSshSessionAtom, { sessionId: "new-b", profileKey: "b", workspacePath: "/b" });
  store.set(managedRemoteSshBindingAtom, { ...a, sessionIds: [] });
  assert.deepEqual(new Set(store.get(remoteSshSessionIdsAtom)), new Set(["old-a", "late-a"]));
  assert.equal(store.get(remoteSshSessionOriginsAtom)["new-b"].profileKey, "b");
  store.set(remoteSshSessionIdsAtom, (ids) => ids.filter((id) => id !== "old-a"));
  assert.equal(store.get(remoteSshSessionOriginsAtom)["old-a"], undefined);
  store.set(remoteSshWorkspacePathAtom, "/other");
  assert.deepEqual(store.get(remoteSshSessionIdsAtom), []);
  store.set(remoteSshWorkspacePathAtom, "/a");
  assert.deepEqual(store.get(remoteSshSessionIdsAtom), ["late-a"]);
});

test("continuations use the selected session's own workspace", () => {
  const binding: RemoteSshBinding = {
    profileKey: "a", label: "A", host: "a", port: 22, username: "user",
    workspacePath: "/a", sessionIds: ["remote-a"],
  };
  const origins = {
    "remote-a": { profileKey: "a", workspacePath: "/a" },
    "remote-b": { profileKey: "b", workspacePath: "/b" },
  };
  assert.deepEqual(remoteWorkspaceRequestForSession("local", binding, origins), {});
  assert.deepEqual(remoteWorkspaceRequestForSession("remote-a", binding, origins), {
    remote_workspace_expected: true,
    remote_workspace_origin: origins["remote-a"],
  });
  assert.equal(remoteWorkspaceRequestForSession("remote-b", binding, origins), null);
  assert.equal(remoteWorkspaceRequestForSession("remote-a", null, origins), null);
});

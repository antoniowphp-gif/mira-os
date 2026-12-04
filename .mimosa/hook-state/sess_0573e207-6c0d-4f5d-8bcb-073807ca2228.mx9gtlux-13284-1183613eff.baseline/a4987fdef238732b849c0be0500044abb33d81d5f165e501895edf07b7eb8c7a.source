import assert from "node:assert/strict";
import test from "node:test";

import { resolveRemoteWorkspacePath } from "./remoteWorkspace";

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

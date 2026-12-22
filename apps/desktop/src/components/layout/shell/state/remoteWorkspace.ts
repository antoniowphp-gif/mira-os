import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

import type { RemoteSshSessionInfo } from "../../../../../shared/remote-ssh-protocol";

/**
 * The persistent half of a remote workspace: which host this conversation tree
 * belongs to, the folder the agent runs in, and the sessions created there.
 *
 * Persisted (localStorage), not memory-only, for a reason that showed up as a
 * real bug: a renderer reload — the agent restarting, HMR, a crash recovery —
 * wiped an in-memory binding, so every remote conversation fell back into
 * "General" and the working directory was gone. A remote conversation belongs
 * to its host even while the connection itself is down.
 */
export interface RemoteSshBinding {
  /** Stable identity of the host: `user@host:port`. */
  profileKey: string;
  label: string;
  host: string;
  port: number;
  username: string;
  /** The folder the agent runs in, ON the host. */
  workspacePath: string;
  /** Session ids created under this binding, newest first. */
  sessionIds: string[];
}

export const remoteSshBindingAtom = atomWithStorage<RemoteSshBinding | null>(
  "miraos-remote-ssh-binding-v1",
  null,
);

export type RemoteSessionOrigin = Pick<RemoteSshBinding, "profileKey" | "workspacePath">;

/** Keep ownership when the active host or folder changes. Session IDs are
 * globally unique, and must never fall back into the local session list. */
export const remoteSshSessionOriginsAtom = atomWithStorage<Record<string, RemoteSessionOrigin>>(
  "miraos-remote-ssh-session-origins-v1",
  {},
);

export function rememberRemoteSessionOrigins(
  origins: Record<string, RemoteSessionOrigin>,
  binding: RemoteSshBinding | null,
): Record<string, RemoteSessionOrigin> {
  if (!binding?.workspacePath) return origins;
  const next = { ...origins };
  for (const id of binding.sessionIds) {
    next[id] = { profileKey: binding.profileKey, workspacePath: binding.workspacePath };
  }
  return next;
}

export function remoteSessionsForOrigin(
  origins: Record<string, RemoteSessionOrigin>,
  origin: RemoteSessionOrigin,
): string[] {
  return Object.keys(origins).filter((id) =>
    origins[id].profileKey === origin.profileKey &&
    origins[id].workspacePath === origin.workspacePath,
  );
}

/** Preserve the outgoing tree and recover the incoming one when switching roots. */
export const managedRemoteSshBindingAtom = atom<
  RemoteSshBinding | null,
  [RemoteSshBinding | null | ((previous: RemoteSshBinding | null) => RemoteSshBinding | null)],
  void
>(
  (get) => get(remoteSshBindingAtom),
  (get, set, update) => {
    const previous = get(remoteSshBindingAtom);
    const next = typeof update === "function" ? update(previous) : update;
    const origins = rememberRemoteSessionOrigins(get(remoteSshSessionOriginsAtom), previous);
    set(remoteSshSessionOriginsAtom, origins);
    if (!next?.workspacePath) {
      set(remoteSshBindingAtom, next);
      return;
    }
    const sameRoot = previous?.profileKey === next.profileKey &&
      previous?.workspacePath === next.workspacePath;
    const sessionIds = sameRoot
      ? next.sessionIds
      : [...new Set([...next.sessionIds, ...remoteSessionsForOrigin(origins, next)])];
    set(remoteSshBindingAtom, { ...next, sessionIds });
  },
);

/**
 * The LIVE connection. Memory-only by necessity: it names a socket held by the
 * main process, which does not survive an app restart.
 */
export const remoteSshSessionAtom = atom<RemoteSshSessionInfo | null>(null);

/** Whether the current unsaved chat draft was explicitly started from the SSH host. */
export const remoteSshNewChatDraftAtom = atom(false);

/**
 * The chosen working directory. Backed by the persisted binding so a reload
 * keeps the agent pointed at the same folder instead of silently going local.
 */
export const remoteSshWorkspacePathAtom = atom<
  string | null,
  [string | null],
  void
>(
  (get) => get(remoteSshBindingAtom)?.workspacePath ?? null,
  (get, set, next: string | null) => {
    const binding = get(remoteSshBindingAtom);
    if (!binding) {
      // Nothing to bind to yet: the connect path creates the binding first.
      return;
    }
    set(managedRemoteSshBindingAtom, {
      ...binding,
      workspacePath: next ?? "",
      // A new root starts a new tree: ids from the previous folder must not
      // appear under this one.
      sessionIds: next && next === binding.workspacePath ? binding.sessionIds : [],
    });
  },
);

/**
 * Sessions created under this binding. Persisted with it, so the host keeps
 * listing its conversations after a reload or a dropped connection.
 */
export const remoteSshSessionIdsAtom = atom<
  string[],
  [string[] | ((prev: string[]) => string[])],
  void
>(
  (get) => get(remoteSshBindingAtom)?.sessionIds ?? [],
  (get, set, next) => {
    const binding = get(remoteSshBindingAtom);
    if (!binding) {
      return;
    }
    const prev = binding.sessionIds ?? [];
    const value = typeof next === "function" ? next(prev) : next;
    const origins = { ...rememberRemoteSessionOrigins(get(remoteSshSessionOriginsAtom), binding) };
    for (const id of prev) {
      if (!value.includes(id)) delete origins[id];
    }
    for (const id of value) {
      origins[id] = { profileKey: binding.profileKey, workspacePath: binding.workspacePath };
    }
    set(remoteSshSessionOriginsAtom, origins);
    set(remoteSshBindingAtom, { ...binding, sessionIds: value });
  },
);

/** Record the root captured when a new chat was sent, even if the user
 * switched roots while the request was in flight. */
export const recordRemoteSshSessionAtom = atom<
  null,
  [RemoteSessionOrigin & { sessionId: string }],
  void
>(null, (get, set, { sessionId, profileKey, workspacePath }) => {
  set(remoteSshSessionOriginsAtom, (origins) => ({
    ...origins,
    [sessionId]: { profileKey, workspacePath },
  }));
  const binding = get(remoteSshBindingAtom);
  if (binding?.profileKey === profileKey && binding.workspacePath === workspacePath) {
    set(remoteSshBindingAtom, {
      ...binding,
      sessionIds: [sessionId, ...binding.sessionIds.filter((id) => id !== sessionId)],
    });
  }
});

export function resolveRemoteWorkspacePath({
  bindingPath,
  selectedSessionId,
  remoteSessionIds,
  isRemoteDraft,
}: {
  bindingPath: string | null;
  selectedSessionId: string | null;
  remoteSessionIds: readonly string[];
  isRemoteDraft: boolean;
}): string | null {
  if (!bindingPath) return null;
  if (selectedSessionId) {
    return remoteSessionIds.includes(selectedSessionId) ? bindingPath : null;
  }
  return isRemoteDraft ? bindingPath : null;
}

/** Resolve continuation requests for the actual session being resumed. */
export function remoteWorkspaceRequestForSession(
  sessionId: string,
  binding: RemoteSshBinding | null,
  origins: Record<string, RemoteSessionOrigin>,
): { remote_workspace_expected: true; remote_workspace_origin: RemoteSessionOrigin } | Record<string, never> | null {
  const origin = origins[sessionId];
  const belongsToBinding = Boolean(binding?.workspacePath && binding.sessionIds.includes(sessionId));
  if (origin && (!belongsToBinding ||
    origin.profileKey !== binding?.profileKey ||
    origin.workspacePath !== binding?.workspacePath)) return null;
  if (!binding || !belongsToBinding) return {};
  return {
    remote_workspace_expected: true,
    remote_workspace_origin: { profileKey: binding.profileKey, workspacePath: binding.workspacePath },
  };
}

/**
 * True when a conversation tree is bound to a host with a folder chosen.
 *
 * Deliberately does NOT require a live connection: which host a conversation
 * belongs to is a property of the conversation, not of whether the socket is up
 * right now.
 */
export const isRemoteWorkspaceAtom = atom((get) =>
  Boolean(get(remoteSshBindingAtom)?.workspacePath),
);

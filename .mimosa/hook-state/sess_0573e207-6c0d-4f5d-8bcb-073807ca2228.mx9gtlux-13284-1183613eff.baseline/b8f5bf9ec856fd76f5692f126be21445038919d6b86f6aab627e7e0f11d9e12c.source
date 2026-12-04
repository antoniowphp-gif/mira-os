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
    set(remoteSshBindingAtom, {
      ...binding,
      workspacePath: next ?? "",
      // A new root starts a new tree: ids from the previous folder must not
      // appear under this one.
      sessionIds: next ? binding.sessionIds : [],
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
    set(remoteSshBindingAtom, { ...binding, sessionIds: value });
  },
);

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
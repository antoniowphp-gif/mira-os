import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";

import type {
  RemoteSshDirectoryListing,
  RemoteSshSessionInfo,
} from "../../shared/remote-ssh-protocol";
import {
  managedRemoteSshBindingAtom,
  remoteSshSessionAtom,
  remoteSshWorkspacePathAtom,
} from "@/components/layout/shell/state/remoteWorkspace";

/**
 * Re-opening a saved profile is shared across every caller: this hook is mounted
 * by the sidebar, the remote section and the composer at the same time, and
 * three simultaneous reconnects used to open three sockets for the same host
 * (only one of which the renderer could ever hold, leaving the other two live
 * in main and invisible).
 */
const reconnectInFlight = new Map<string, Promise<RemoteSshSessionInfo>>();

function reconnectRemoteProfileOnce(
  profileId: string,
): Promise<RemoteSshSessionInfo> {
  const pending = reconnectInFlight.get(profileId);
  if (pending) {
    return pending;
  }
  const attempt = window.electronAPI.remoteSsh
    .reconnect({ profileId })
    .then((result) => result.session)
    .finally(() => {
      reconnectInFlight.delete(profileId);
    });
  reconnectInFlight.set(profileId, attempt);
  return attempt;
}

/**
 * Renderer-side state for the single active SSH workspace.
 *
 * One session at a time on purpose: a chat is bound to one working directory, so
 * two live remote roots would make every relative path ambiguous. Connecting
 * replaces the previous session instead of stacking a second one.
 *
 * The socket lives in main; the BINDING (host + folder + its sessions) is
 * persisted, so a renderer reload re-adopts the host's conversation tree instead
 * of dropping it back into General.
 */
export function useRemoteSshWorkspace() {
  const [session, setSession] = useAtom(remoteSshSessionAtom);
  const [binding, setBinding] = useAtom(managedRemoteSshBindingAtom);
  const workspacePath = useAtomValue(remoteSshWorkspacePathAtom);
  const setWorkspacePath = useSetAtom(remoteSshWorkspacePathAtom);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read inside callbacks without making every callback depend on the atom.
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // Re-adopt a connection main still holds (renderer reload / HMR), and — when a
  // binding exists but no socket does — re-open it from the saved profile.
  //
  // A binding survives an app restart; a socket never does. Without the
  // reconnect a host-backed workspace came back "bound but disconnected", so
  // every send was refused until the user re-entered credentials by hand.
  // Credentials are read from the OS keychain by main, never stored here.
  const reconnectedProfileRef = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const unsubscribe = window.electronAPI.remoteSsh.onSessionChange(
      (changed) => {
        if (sessionRef.current?.sessionId !== changed.sessionId) {
          return;
        }
        setSession(changed.state === "connected" ? changed : null);
      },
    );
    void window.electronAPI.remoteSsh
      .listSessions()
      .then(async (sessions) => {
        if (cancelled) {
          return;
        }
        const bindingProfileId = binding?.profileKey?.trim() || null;
        // Prefer the session this workspace is bound to. Adopting whatever
        // connection happens to be live made the sidebar show one host while
        // the binding (and its chats) pointed at another, and the next
        // "New chat" was then refused as disconnected.
        const connected = bindingProfileId
          ? sessions.find(
              (candidate) =>
                candidate.state === "connected" &&
                candidate.profileId === bindingProfileId,
            )
          : sessions.find((candidate) => candidate.state === "connected");
        if (connected) {
          setSession(connected);
          return;
        }
        // Nothing live. If this install remembers a host, re-open it once.
        const persistedProfileId = binding?.profileKey?.trim();
        if (!persistedProfileId) {
          return;
        }
        if (reconnectedProfileRef.current === persistedProfileId) {
          return;
        }
        reconnectedProfileRef.current = persistedProfileId;
        setConnecting(true);
        try {
          const reconnected = await reconnectRemoteProfileOnce(
            persistedProfileId,
          );
          if (!cancelled) {
            setSession(reconnected);
            setError(null);
          }
        } catch (caught) {
          // Expected when the keychain has no password (a manual reconnect is
          // required). Surface it softly: the binding stays, so the chats and
          // the folder are still listed and the user can connect from there.
          if (!cancelled) {
            setError(
              caught instanceof Error
                ? caught.message
                : "Could not reconnect to the saved host.",
            );
          }
        } finally {
          if (!cancelled) {
            setConnecting(false);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe();
    };
    // `binding?.profileKey` is the identity that matters; re-running on the whole
    // binding object would re-trigger on every chat id appended to the tree.
  }, [setSession, binding?.profileKey]);

  /** Persist which host this conversation tree belongs to. */
  const bindHost = useCallback(
    (info: RemoteSshSessionInfo, remotePath: string) => {
      setBinding((previous) => ({
        profileKey: info.profileId,
        label: info.label,
        host: info.host,
        port: info.port,
        username: info.username,
        workspacePath: remotePath,
        // Same host + same folder keeps its chats; a different root starts a
        // fresh tree so ids never cross roots.
        sessionIds:
          previous?.profileKey === info.profileId &&
          previous?.workspacePath === remotePath
            ? previous.sessionIds
            : [],
      }));
    },
    [setBinding],
  );

  const connect = useCallback(
    async (request: Parameters<typeof window.electronAPI.remoteSsh.connect>[0]) => {
      setConnecting(true);
      setError(null);
      try {
        // Replace, don't stack: a second remote root would make the chat's cwd
        // ambiguous.
        const previous = sessionRef.current;
        if (previous) {
          await window.electronAPI.remoteSsh
            .disconnect(previous.sessionId)
            .catch(() => undefined);
        }
        const result = await window.electronAPI.remoteSsh.connect(request);
        setSession(result.session);
        return result;
      } catch (caught) {
        const message =
          caught instanceof Error
            ? caught.message
            : "The connection could not be opened.";
        setError(message);
        throw caught;
      } finally {
        setConnecting(false);
      }
    },
    [setSession],
  );

  /**
   * Adopt a session the dialog already established. The dialog owns the
   * credential form, so it calls `connect` itself and hands the result here.
   */
  const onConnected = useCallback(
    (next: RemoteSshSessionInfo, _secretPersisted: boolean) => {
      setError(null);
      setConnecting(false);
      setSession(next);
      // Bind immediately, at the remembered folder when there is one. The folder
      // picker overwrites this the moment the user commits a root; binding now
      // keeps the host's existing chats visible while that happens.
      const remembered =
        binding?.profileKey === next.profileId ? binding.workspacePath : "";
      // Clear the previous root for a different host so the folder picker
      // opens and its sessions cannot appear under the new connection.
      bindHost(next, remembered);
    },
    [setSession, bindHost, binding],
  );

  const disconnect = useCallback(async () => {
    const current = sessionRef.current;
    setSession(null);
    if (!current) {
      return;
    }
    await window.electronAPI.remoteSsh
      .disconnect(current.sessionId)
      .catch(() => undefined);
  }, [setSession]);

  const listDirectory = useCallback(
    async (remotePath: string): Promise<RemoteSshDirectoryListing> => {
      const current = sessionRef.current;
      if (!current) {
        throw new Error("Connect to a server first.");
      }
      return window.electronAPI.remoteSsh.listDirectory({
        sessionId: current.sessionId,
        path: remotePath,
      });
    },
    [],
  );

  /**
   * Commit the chosen folder. This is the ONLY thing that moves the agent's cwd
   * — browsing the host leaves it untouched, so looking around never silently
   * changes where the agent runs.
   */
  const selectWorkspacePath = useCallback(
    async (remotePath: string) => {
      const current = sessionRef.current;
      if (!current) {
        throw new Error("Connect to a server first.");
      }
      await window.electronAPI.remoteSsh.selectWorkspacePath({
        sessionId: current.sessionId,
        path: remotePath,
      });
      bindHost(current, remotePath);
      setWorkspacePath(remotePath);
    },
    [bindHost, setWorkspacePath],
  );

  /** Forget the host entirely (used when the user disconnects for good). */
  const clearBinding = useCallback(() => {
    setBinding(null);
    setWorkspacePath(null);
  }, [setBinding, setWorkspacePath]);

  const clearBindingForProfile = useCallback(
    (profileId: string) => {
      if (binding?.profileKey === profileId) {
        setBinding(null);
      }
      if (sessionRef.current?.profileId === profileId) {
        setSession(null);
      }
    },
    [binding, setBinding, setSession],
  );

  return {
    session,
    binding,
    workspacePath,
    setWorkspacePath,
    connecting,
    error,
    connect,
    onConnected,
    disconnect,
    clearBinding,
    clearBindingForProfile,
    listDirectory,
    selectWorkspacePath,
  };
}

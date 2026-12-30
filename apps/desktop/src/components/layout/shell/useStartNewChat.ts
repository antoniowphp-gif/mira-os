import { useAtomValue, useSetAtom } from "jotai";
import { useCallback } from "react";
import { toast } from "sonner";
import {
  activeWebAppSurfaceAtom,
  chatPanelViewAtom,
  chatSessionOpenRequestAtom,
  focusModeAtom,
  nextSessionOpenRequestKey,
  projectViewAtom,
  selectedSessionIdAtom,
  workspaceOverlayAtom,
} from "./state/ui";
import {
  remoteSshBindingAtom,
  remoteSshNewChatDraftAtom,
  remoteSshSessionAtom,
  remoteSshSessionOriginsAtom,
} from "./state/remoteWorkspace";
import {
  inferLastChatTarget,
  lastChatTargetsAtom,
  resolveNewChatTarget,
  type LastChatTarget,
  type NewChatTarget,
} from "./state/newChatTarget";

export type { NewChatTarget } from "./state/newChatTarget";

/**
 * Opens a fresh chat as an unsaved draft. The default follows the last
 * successfully started workspace chat. Callers can explicitly choose a root.
 * ChatPane lazily creates and
 * activates the session on the first sent message, so abandoned clicks never
 * leave empty session rows behind.
 */
export function useStartNewChat(workspaceId: string | null): {
  startNewChat: (target?: NewChatTarget) => Promise<void>;
  starting: boolean;
} {
  const setProjectView = useSetAtom(projectViewAtom);
  const setWorkspaceOverlay = useSetAtom(workspaceOverlayAtom);
  const setActiveWebAppSurface = useSetAtom(activeWebAppSurfaceAtom);
  const setChatPanelView = useSetAtom(chatPanelViewAtom);
  const setFocusMode = useSetAtom(focusModeAtom);
  const setSelectedSessionId = useSetAtom(selectedSessionIdAtom);
  const setSessionOpenRequest = useSetAtom(chatSessionOpenRequestAtom);
  const setRemoteSshNewChatDraft = useSetAtom(remoteSshNewChatDraftAtom);
  const lastChatTargets = useAtomValue(lastChatTargetsAtom);
  const remoteBinding = useAtomValue(remoteSshBindingAtom);
  const remoteSession = useAtomValue(remoteSshSessionAtom);
  const remoteOrigins = useAtomValue(remoteSshSessionOriginsAtom);

  const startNewChat = useCallback(async (requestedTarget?: NewChatTarget) => {
    if (!workspaceId) return;
    let last: LastChatTarget | undefined = lastChatTargets[workspaceId];
    if (!requestedTarget && !last) {
      try {
        const result = await window.electronAPI.workspace.listMainSessions(workspaceId, null);
        last = inferLastChatTarget(result.sessions ?? [], remoteBinding, remoteOrigins);
      } catch (error) {
        // History is only needed to choose the default destination. A failed
        // lookup must not prevent a new local draft from opening; explicit SSH
        // actions pass `requestedTarget: "remote"` and never enter this branch.
        console.warn(
          "Could not determine the last workspace chat; opening a local draft instead.",
          error,
        );
      }
    }
    const target = requestedTarget ?? resolveNewChatTarget(
      last,
      remoteBinding,
      remoteSession?.profileId ?? null,
    );
    if (!target) {
      toast.error("Reconnect to the last remote workspace to start a new chat.");
      return;
    }
    setProjectView(null);
    setWorkspaceOverlay(null);
    // Leave any open MiraApp surface — a New chat isn't tied to an app, so this
    // also clears the surface-based API-key gate (OmniSocials/Publora); otherwise
    // the gate would follow you into an unrelated fresh chat.
    setActiveWebAppSurface(null);
    setChatPanelView("chat");
    setSelectedSessionId(null);
    setRemoteSshNewChatDraft(target === "remote");
    setFocusMode(true);
    setSessionOpenRequest({
      sessionId: "",
      requestKey: nextSessionOpenRequestKey(),
      mode: "draft",
      parentSessionId: null,
      clearComposer: true,
    });
  }, [
    workspaceId,
    lastChatTargets,
    remoteBinding,
    remoteSession,
    remoteOrigins,
    setProjectView,
    setWorkspaceOverlay,
    setActiveWebAppSurface,
    setChatPanelView,
    setSelectedSessionId,
    setRemoteSshNewChatDraft,
    setFocusMode,
    setSessionOpenRequest,
  ]);

  return { startNewChat, starting: false };
}

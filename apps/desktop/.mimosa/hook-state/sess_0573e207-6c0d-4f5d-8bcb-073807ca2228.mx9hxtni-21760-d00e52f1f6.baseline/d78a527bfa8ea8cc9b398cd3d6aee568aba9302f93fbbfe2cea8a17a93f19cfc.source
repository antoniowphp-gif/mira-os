import { useSetAtom } from "jotai";
import { useCallback } from "react";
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
import { remoteSshNewChatDraftAtom } from "./state/remoteWorkspace";

export type NewChatTarget = "local" | "remote";

/**
 * Opens a fresh chat as an unsaved draft. New chats are local unless a caller
 * explicitly starts one from the SSH host. ChatPane lazily creates and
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

  const startNewChat = useCallback(async (target: NewChatTarget = "local") => {
    if (!workspaceId) return;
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

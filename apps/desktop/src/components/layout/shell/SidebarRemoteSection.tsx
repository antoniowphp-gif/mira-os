import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useState } from "react";

import {
  ComputerTerminal,
  Folder,
  Loader2,
  MoreHorizontal,
  Plus,
  Server,
} from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  remoteSshSessionAtom,
  remoteSshWorkspacePathAtom,
} from "./state/remoteWorkspace";
import { selectedSessionIdAtom } from "./state/ui";
import { useRemoteSshWorkspace } from "@/lib/useRemoteSshWorkspace";

export interface RemoteChatRow {
  sessionId: string;
  title: string;
  running?: boolean;
}

/**
 * The folder's own name for the chat row ("/srv/app" → "app"). Root stays "/"
 * so a remote root reads as a root rather than an empty label.
 */
function basename(remotePath: string): string {
  const trimmed = remotePath.replace(/\/+$/, "");
  if (!trimmed) {
    return "/";
  }
  const segment = trimmed.split("/").pop() ?? "";
  return segment || "/";
}

/**
 * "Remote SSH" category in the sidebar.
 *
 * Mirrors ZCode's remote host section: the connected host is a first-class tree
 * root — host → working directory → its conversations — and every chat opened
 * under it is bound to that host.
 *
 * The host row carries its own actions (overflow menu + new chat) so a
 * connected host is usable on its own; connecting again is not the only thing
 * you can do once you are connected.
 *
 * SSH is the only transport. SFTP is how files move over this same session, so
 * there is deliberately no separate SFTP/FTP entry.
 */
export function SidebarRemoteSection({
  onConnect,
  onNewChat,
  onOpenChat,
  onRenameChat,
  onDeleteChat,
  chats,
  loadingChats,
}: {
  onConnect: () => void;
  /** Start a fresh conversation bound to the current host + folder. */
  onNewChat: () => void;
  /** Open an existing conversation created under this connection. */
  onOpenChat: (sessionId: string) => void;
  /** Rename a conversation, exactly as a local one can be renamed. */
  onRenameChat: (chat: RemoteChatRow) => void;
  /** Delete a conversation, exactly as a local one can be deleted. */
  onDeleteChat: (chat: RemoteChatRow) => void;
  /** Conversations created under this connection, newest first. */
  chats: RemoteChatRow[];
  loadingChats?: boolean;
}) {
  const session = useAtomValue(remoteSshSessionAtom);
  const workspacePath = useAtomValue(remoteSshWorkspacePathAtom);
  const setWorkspacePath = useSetAtom(remoteSshWorkspacePathAtom);
  const { disconnect } = useRemoteSshWorkspace();
  const [expanded, setExpanded] = useState(true);

  const selectedSessionId = useAtomValue(selectedSessionIdAtom);

  const connected = Boolean(session && workspacePath);

  const changeFolder = useCallback(() => {
    // Clearing the path re-opens the picker. The binding itself survives (it
    // names the host); its chat list resets because a new root is a new tree.
    setWorkspacePath(null);
  }, [setWorkspacePath]);

  const handleDisconnect = useCallback(() => {
    // Disconnecting drops the socket only. The host binding — and therefore its
    // conversations — stays, so reconnecting returns to the same tree instead of
    // scattering those chats into "General".
    void disconnect();
  }, [disconnect]);

  return (
    <div className="mb-2 flex flex-col gap-0.5 px-2" data-remote-section="true">
      <div className="group flex items-center gap-1 px-2 pt-2 pb-1">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <span className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Remote SSH
          </span>
          {session ? (
            <span
              aria-hidden
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                connected ? "bg-emerald-500" : "bg-amber-500",
              )}
            />
          ) : null}
        </button>
        <button
          type="button"
          aria-label="New SSH connection"
          title="New SSH connection"
          onClick={onConnect}
          className="grid size-5 scale-90 place-items-center rounded text-muted-foreground opacity-0 transition-[color,opacity,transform,scale] duration-snappy ease-out-expo group-hover:scale-100 group-hover:opacity-100 hover:text-foreground focus-visible:scale-100 focus-visible:opacity-100"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {!expanded ? null : session ? (
        <div className="flex flex-col gap-0.5">
          {/* Host row: the connection, plus its own actions. */}
          <div
            className="group/host relative flex items-center gap-1.5 rounded-md px-2 py-1"
            data-remote-host={session.label}
          >
            <span className="grid size-4 shrink-0 place-items-center text-muted-foreground">
              <Server className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
              {session.label}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground transition-opacity group-hover/host:opacity-0">
              {session.username}@{session.host}
            </span>
            {/*
              The actions overlay the address instead of replacing it via
              `hidden`/`flex`. Toggling `display` removes the dropdown trigger
              from layout, so the popup measures a zero-size anchor and opens in
              the wrong place — which is exactly what happened on hover. Absolute
              positioning keeps the trigger's box stable AND leaves the row's
              width unchanged, so nothing shifts as the pointer arrives.
            */}
            <span className="pointer-events-none absolute inset-y-0 right-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/host:pointer-events-auto group-hover/host:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
              {connected ? (
                <button
                  type="button"
                  aria-label="New chat on this host"
                  title="New chat"
                  onClick={onNewChat}
                  className="grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-foreground/8 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground"
                >
                  <Plus className="size-3.5" />
                </button>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`Actions for ${session.label}`}
                      title="More"
                      className="grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-foreground/8 hover:text-foreground"
                    />
                  }
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  <DropdownMenuItem
                    disabled={!connected}
                    onClick={onNewChat}
                  >
                    <Plus className="size-4" />
                    New chat
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={changeFolder}>
                    <Folder className="size-4" />
                    Change folder…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onConnect}>
                    <ComputerTerminal className="size-4" />
                    New connection…
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleDisconnect}>
                    Disconnect
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          </div>

          {/* No standalone folder row: the working directory is shown on each
              conversation instead, so a chat reads as
              "folder <path> · <title>" rather than in two stacked blocks. */}
          {workspacePath ? null : (
            <div className="flex items-center gap-1.5 py-1 pl-6 pr-2 text-[11px] text-muted-foreground">
              <ComputerTerminal className="size-3.5 shrink-0" />
              Choosing a folder…
            </div>
          )}

          {/* Conversations created under this connection. */}
          {loadingChats && chats.length === 0 ? (
            <div className="flex items-center gap-1.5 py-1 pl-6 pr-2 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Loading chats…
            </div>
          ) : chats.length > 0 ? (
            <div className="flex flex-col gap-0.5">
              {chats.map((chat) => (
                <div
                  key={chat.sessionId}
                  className={cn(
                    // `relative` anchors the actions overlay, matching the
                    // local session rows in Sidebar.tsx.
                    "group/chat relative flex items-center gap-1.5 rounded-md pr-1 transition-colors hover:bg-foreground/4",
                    selectedSessionId === chat.sessionId
                      ? "bg-foreground/8"
                      : "",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onOpenChat(chat.sessionId)}
                    data-remote-chat={chat.sessionId}
                    title={
                      workspacePath
                        ? `${chat.title || "New chat"} — ${workspacePath}`
                        : chat.title || "New chat"
                    }
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-1.5 py-1 pl-4 pr-6 text-left text-[11px]",
                      selectedSessionId === chat.sessionId
                        ? "font-medium text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {/* Folder icon + the directory this chat runs in, then the
                        generated title — one row per conversation, the way a
                        remote chat is identified. */}
                    <Folder className="size-3 shrink-0 text-muted-foreground" />
                    <span className="max-w-[38%] shrink-0 truncate font-mono text-[10px] text-muted-foreground">
                      {workspacePath ? basename(workspacePath) : ""}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {chat.title || "New chat"}
                    </span>
                    {chat.running ? (
                      <span
                        aria-label="Running"
                        className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500"
                      />
                    ) : null}
                  </button>
                  {/* Rename / delete per conversation, mirroring the local
                      session rows. Revealed on hover so the row stays calm. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <button
                          type="button"
                          aria-label={`Actions for ${chat.title || "chat"}`}
                          title="More"
                          className="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100 group-hover/chat:opacity-100 data-[popup-open]:opacity-100"
                        />
                      }
                    >
                      <MoreHorizontal className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-40">
                      <DropdownMenuItem onClick={() => onRenameChat(chat)}>
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => onDeleteChat(chat)}>
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ))}
            </div>
          ) : connected ? (
            <p className="py-1 pl-6 pr-2 text-[11px] text-muted-foreground">
              No chats yet.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="px-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-start gap-2 text-xs"
            onClick={onConnect}
          >
            <ComputerTerminal className="size-3.5" />
            Connect over SSH…
          </Button>
        </div>
      )}
    </div>
  );
}
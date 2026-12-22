import type { ReactNode } from "react";

import { Loader2 } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

/** Shared conversation row so local and SSH chats keep the same title and status layout. */
export function SidebarConversationRow({
  title,
  tooltip,
  dataRemoteChat,
  selected,
  unread = false,
  running = false,
  onOpen,
  children,
}: {
  title: string;
  tooltip?: string;
  dataRemoteChat?: string;
  selected: boolean;
  unread?: boolean;
  running?: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "group/session relative flex h-7 items-center rounded-md text-sm transition-colors",
        selected
          ? "bg-foreground/[0.07] text-foreground"
          : "text-foreground hover:bg-foreground/4",
      )}
    >
      <button
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pr-7 pl-2 text-left"
        onClick={onOpen}
        data-remote-chat={dataRemoteChat}
        title={tooltip ?? title}
        type="button"
      >
        <span
          aria-hidden
          className={cn(
            "size-2 shrink-0 rounded-full",
            unread ? "bg-blue-500" : "border border-muted-foreground/40",
          )}
          title={unread ? "New activity" : undefined}
        />
        <span className="flex-1 truncate">{title}</span>
      </button>
      {running ? (
        <Loader2
          aria-label="Working"
          className="pointer-events-none absolute top-1/2 right-2 size-3 -translate-y-1/2 animate-spin text-muted-foreground transition-opacity group-hover/session:opacity-0"
        />
      ) : null}
      {children}
    </div>
  );
}

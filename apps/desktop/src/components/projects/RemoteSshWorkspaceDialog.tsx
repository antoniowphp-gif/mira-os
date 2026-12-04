import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

import { Button } from "@/components/ui/button";
import { RemoteDirectoryPicker } from "@/components/projects/RemoteDirectoryPicker";
import type {
  RemoteSshDirectoryListing,
  RemoteSshSessionInfo,
} from "../../../shared/remote-ssh-protocol";

/**
 * After the SSH session opens, choose the directory the chat works in. This is
 * the remote counterpart of picking a project folder: the conversation's cwd is
 * the chosen path on the server, and it can't be left unset — a chat with no
 * root would run the agent in an undefined location.
 */
export function RemoteSshWorkspaceDialog({
  open,
  session,
  listDirectory,
  onSelect,
  onCancel,
}: {
  open: boolean;
  session: RemoteSshSessionInfo;
  listDirectory: (remotePath: string) => Promise<RemoteSshDirectoryListing>;
  onSelect: (remotePath: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[90] bg-foreground/25 backdrop-blur-[2px] ease-emphasized data-open:duration-snappy data-open:animate-in data-open:fade-in-0 data-closed:duration-tap data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup className="fixed top-[16%] left-1/2 z-[100] w-[520px] max-w-[calc(100vw-2rem)] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-popover p-6 shadow-2xl outline-none ease-out-expo data-open:duration-stride data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98] data-closed:duration-tap data-closed:animate-out data-closed:fade-out-0">
          <div className="flex flex-col gap-4">
            <div>
              <DialogPrimitive.Title className="text-lg font-semibold text-foreground">
                Choose the workspace folder
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-2 text-sm text-muted-foreground">
                Connected to {session.label} ({session.username}@{session.host}
                :{session.port}). Pick the directory this chat should work in.
              </DialogPrimitive.Description>
            </div>

            <RemoteDirectoryPicker
              listDirectory={listDirectory}
              onSelect={(path) => void onSelect(path)}
            />

            <div className="flex justify-end">
              <Button type="button" variant="ghost" onClick={onCancel}>
                Disconnect
              </Button>
            </div>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
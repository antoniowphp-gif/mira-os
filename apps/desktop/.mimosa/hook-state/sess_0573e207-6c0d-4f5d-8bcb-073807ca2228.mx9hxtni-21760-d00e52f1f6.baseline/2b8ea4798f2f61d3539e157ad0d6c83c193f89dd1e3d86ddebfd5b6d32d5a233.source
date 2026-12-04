import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronRight, Folder, Loader2 } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import type { RemoteSshDirectoryListing } from "../../../shared/remote-ssh-protocol";

/**
 * Browse the remote filesystem and pick the working directory for this chat.
 *
 * This is the project selector's remote counterpart: the chosen path becomes the
 * session's cwd on the remote host. Children are NOT listed inline — only the
 * current directory, with drill-down — because a deep tree fetched eagerly is
 * slow over the network and mostly noise.
 */
export function RemoteDirectoryPicker({
  listDirectory,
  disabled,
  onSelect,
  selectedPath,
}: {
  listDirectory: (remotePath: string) => Promise<RemoteSshDirectoryListing>;
  disabled?: boolean;
  onSelect: (remotePath: string) => void;
  selectedPath?: string | null;
}) {
  const [listing, setListing] = useState<RemoteSshDirectoryListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualPath, setManualPath] = useState("");

  const load = useCallback(
    async (remotePath: string) => {
      setLoading(true);
      setError(null);
      try {
        const next = await listDirectory(remotePath);
        setListing(next);
        setManualPath(next.path);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not read that directory.",
        );
      } finally {
        setLoading(false);
      }
    },
    [listDirectory],
  );

  // Open at home; the effect is keyed on the loader so a reconnect refetches.
  useEffect(() => {
    void load(selectedPath ?? "~");
  }, [load, selectedPath]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled || loading || !listing?.parentPath}
          onClick={() => {
            if (listing?.parentPath) {
              void load(listing.parentPath);
            }
          }}
        >
          Up
        </Button>
        <Input
          value={manualPath}
          placeholder="~"
          className="h-8 flex-1 font-mono text-xs"
          onChange={(event) => setManualPath(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void load(manualPath);
            }
          }}
        />
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
        {loading ? (
          <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Reading…
          </div>
        ) : listing && listing.entries.length > 0 ? (
          listing.entries
            .filter((entry) => entry.isDirectory)
            .map((entry) => (
              <button
                key={entry.path}
                type="button"
                disabled={disabled}
                onClick={() => void load(entry.path)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-foreground/4"
              >
                <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
              </button>
            ))
        ) : (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            No subdirectories.
          </p>
        )}
      </div>

      <Button
        type="button"
        size="sm"
        disabled={disabled || !listing}
        onClick={() => {
          if (listing) {
            onSelect(listing.path);
          }
        }}
      >
        Use {listing?.path ?? "this folder"}
      </Button>
    </div>
  );
}

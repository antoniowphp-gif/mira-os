import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft,
  ChevronRight,
  ComputerTerminal,
  Loader2,
  Server,
  Trash2,
} from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import type {
  RemoteSshAuthMethod,
  RemoteSshProfile,
  RemoteSshSessionInfo,
} from "../../../shared/remote-ssh-protocol";

/**
 * Two-step SSH connect: pick a saved host or "New connection", then credentials.
 *
 * SSH is the only transport offered. SFTP is how files move over this same
 * session — it is not a peer option, and there is deliberately no FTP entry,
 * because neither is a separate way to connect.
 */
export function RemoteSshConnectDialog({
  open,
  onOpenChange,
  onConnected,
  boundProfileId,
  onProfileDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConnected: (session: RemoteSshSessionInfo, secretPersisted: boolean) => void;
  boundProfileId: string | null;
  onProfileDeleted: (profileId: string) => void;
}) {
  const [step, setStep] = useState<"pick" | "form" | "confirm-delete">("pick");
  const [profiles, setProfiles] = useState<RemoteSshProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] =
    useState<RemoteSshProfile | null>(null);

  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [username, setUsername] = useState("");
  const [authMethod, setAuthMethod] = useState<RemoteSshAuthMethod>("password");
  const [password, setPassword] = useState("");
  const [privateKeyPath, setPrivateKeyPath] = useState("");
  const [passphrase, setPassphrase] = useState("");

  const [connecting, setConnecting] = useState(false);
  const [deletingProfile, setDeletingProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProfiles = useCallback(async () => {
    setLoadingProfiles(true);
    try {
      setProfiles((await window.electronAPI.remoteSsh.listProfiles()) ?? []);
    } catch {
      setProfiles([]);
    } finally {
      setLoadingProfiles(false);
    }
  }, []);

  const resetForm = useCallback(() => {
    setSelectedId(null);
    setHost("");
    setPort("22");
    setUsername("");
    setAuthMethod("password");
    setPassword("");
    setPrivateKeyPath("");
    setPassphrase("");
    setError(null);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    setStep("pick");
    setPendingDelete(null);
    resetForm();
    void loadProfiles();
  }, [open, loadProfiles, resetForm]);

  const fillFromProfile = (profile: RemoteSshProfile) => {
    setSelectedId(profile.id);
    setHost(profile.host);
    setPort(String(profile.port));
    setUsername(profile.username);
    setAuthMethod(profile.authMethod);
    setPrivateKeyPath(profile.privateKeyPath ?? "");
    // A saved secret lives in the OS keychain; main reads it back on connect.
    setPassword("");
    setPassphrase("");
    setError(null);
    setStep("form");
  };

  const connect = async () => {
    setError(null);
    if (!host.trim()) {
      setError("Host is required.");
      return;
    }
    if (!username.trim()) {
      setError("Username is required.");
      return;
    }
    if (authMethod === "privateKey" && !privateKeyPath.trim()) {
      setError("Choose the private key file.");
      return;
    }
    if (authMethod === "password" && !password && !selectedId) {
      setError("Enter the password.");
      return;
    }

    const parsedPort = Number.parseInt(port, 10);
    setConnecting(true);
    try {
      const result = await window.electronAPI.remoteSsh.connect({
        host: host.trim(),
        port: Number.isInteger(parsedPort) ? parsedPort : 22,
        username: username.trim(),
        authMethod,
        ...(password ? { password } : {}),
        ...(authMethod === "privateKey"
          ? { privateKeyPath: privateKeyPath.trim() }
          : {}),
        ...(passphrase ? { privateKeyPassphrase: passphrase } : {}),
      });
      onConnected(result.session, result.secretPersisted);
      onOpenChange(false);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The connection could not be opened.",
      );
    } finally {
      setConnecting(false);
    }
  };

  const confirmDeleteProfile = async () => {
    const profile = pendingDelete;
    if (!profile || deletingProfile) {
      return;
    }

    setError(null);
    setDeletingProfile(true);
    try {
      const deleted = await window.electronAPI.remoteSsh.deleteProfile(
        profile.id,
      );
      if (!deleted) {
        setError(
          "The connection could not be deleted. It may already have been removed.",
        );
        return;
      }
      setProfiles((current) =>
        current.filter((candidate) => candidate.id !== profile.id),
      );
      onProfileDeleted(profile.id);
      setPendingDelete(null);
      setStep("pick");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The connection could not be deleted.",
      );
    } finally {
      setDeletingProfile(false);
    }
  };

  const openKeyFile = async () => {
    try {
      const chosen = await window.electronAPI.remoteSsh.pickPrivateKey();
      if (chosen) {
        setPrivateKeyPath(chosen);
        setError(null);
      }
    } catch {
      // Typing the path stays available.
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[90] bg-foreground/25 backdrop-blur-[2px] ease-emphasized data-open:duration-snappy data-open:animate-in data-open:fade-in-0 data-closed:duration-tap data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup className="fixed top-[18%] left-1/2 z-[100] w-[540px] max-w-[calc(100vw-2rem)] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-popover p-6 shadow-2xl outline-none ease-out-expo data-open:duration-stride data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98] data-closed:duration-tap data-closed:animate-out data-closed:fade-out-0">
          {step === "pick" ? (
            <div className="flex flex-col gap-4">
              <div>
                <DialogPrimitive.Title className="text-lg font-semibold text-foreground">
                  Connect to a server
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-2 text-sm text-muted-foreground">
                  Work on the remote machine as a workspace. Files are read over
                  the same SSH session.
                </DialogPrimitive.Description>
              </div>

              {loadingProfiles ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : profiles.length > 0 ? (
                <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
                  {profiles.map((profile) => (
                    <div
                      key={profile.id}
                      role="group"
                      className="flex items-center gap-1 rounded-xl border border-border bg-background/40 p-1 transition-colors hover:bg-foreground/4"
                    >
                      <button
                        type="button"
                        onClick={() => fillFromProfile(profile)}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left"
                      >
                        <span className="grid size-8 place-items-center rounded-lg bg-foreground/6 text-muted-foreground">
                          <Server className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {profile.label}
                          </span>
                          <span className="block truncate font-mono text-xs text-muted-foreground">
                            {profile.username}@{profile.host}:{profile.port}
                          </span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete connection to ${profile.label}`}
                        disabled={deletingProfile}
                        onClick={() => {
                          setError(null);
                          setPendingDelete(profile);
                          setStep("confirm-delete");
                        }}
                        className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setStep("form");
                }}
                className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2.5 text-left transition-colors hover:bg-foreground/4"
              >
                <span className="grid size-8 place-items-center rounded-lg bg-foreground/6 text-muted-foreground">
                  <ComputerTerminal className="size-4" />
                </span>
                <span className="flex-1 text-sm font-medium text-foreground">
                  New connection
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : step === "confirm-delete" ? (
            <div className="flex flex-col gap-4">
              <div>
                <DialogPrimitive.Title className="text-lg font-semibold text-foreground">
                  Delete SSH connection?
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-2 text-sm text-muted-foreground">
                  {pendingDelete?.id === boundProfileId ? (
                    <>
                      Removing this saved connection clears its remote chat
                      binding. Future messages in these chats will run on the
                      local workspace. Remote files and chat history are not
                      deleted.
                    </>
                  ) : (
                    <>
                      Removing this saved connection disconnects its SSH/SFTP
                      session and deletes its local saved credentials. Remote
                      files and chat history are not deleted.
                    </>
                  )}
                </DialogPrimitive.Description>
              </div>

              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={deletingProfile}
                  onClick={() => {
                    setPendingDelete(null);
                    setError(null);
                    setStep("pick");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={deletingProfile || !pendingDelete}
                  onClick={() => void confirmDeleteProfile()}
                >
                  {deletingProfile ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Deleting…
                    </>
                  ) : (
                    "Delete connection"
                  )}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <DialogPrimitive.Title className="text-lg font-semibold text-foreground">
                  SSH connection
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-2 text-sm text-muted-foreground">
                  Credentials are stored in your system keychain when available.
                </DialogPrimitive.Description>
              </div>

              <div className="grid grid-cols-[1fr_110px] gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="ssh-host">Host</Label>
                  <Input
                    id="ssh-host"
                    value={host}
                    placeholder="192.168.1.20 or server.example.com"
                    onChange={(event) => {
                      setHost(event.target.value);
                      setError(null);
                    }}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ssh-port">Port</Label>
                  <Input
                    id="ssh-port"
                    inputMode="numeric"
                    value={port}
                    onChange={(event) => {
                      setPort(event.target.value);
                      setError(null);
                    }}
                  />
                </div>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="ssh-user">Username</Label>
                <Input
                  id="ssh-user"
                  value={username}
                  placeholder="root"
                  onChange={(event) => {
                    setUsername(event.target.value);
                    setError(null);
                  }}
                />
              </div>

              <div className="grid gap-1.5">
                <Label>Authentication</Label>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1">
                  {(
                    [
                      ["password", "Password"],
                      ["privateKey", "Private key"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setAuthMethod(value);
                        setError(null);
                      }}
                      className={cn(
                        "rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
                        authMethod === value
                          ? "bg-foreground/10 text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {authMethod === "password" ? (
                <div className="grid gap-1.5">
                  <Label htmlFor="ssh-password">Password</Label>
                  <Input
                    id="ssh-password"
                    type="password"
                    value={password}
                    placeholder={
                      selectedId ? "Leave empty to use the saved password" : ""
                    }
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError(null);
                    }}
                  />
                </div>
              ) : (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor="ssh-key">Private key file</Label>
                    <div className="flex gap-2">
                      <Input
                        id="ssh-key"
                        className="flex-1"
                        value={privateKeyPath}
                        placeholder="~/.ssh/id_ed25519"
                        onChange={(event) => {
                          setPrivateKeyPath(event.target.value);
                          setError(null);
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void openKeyFile()}
                      >
                        Browse…
                      </Button>
                    </div>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="ssh-passphrase">
                      Passphrase (if the key has one)
                    </Label>
                    <Input
                      id="ssh-passphrase"
                      type="password"
                      value={passphrase}
                      onChange={(event) => {
                        setPassphrase(event.target.value);
                        setError(null);
                      }}
                    />
                  </div>
                </>
              )}

              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setStep("pick")}
                  disabled={connecting}
                >
                  <ArrowLeft className="size-4" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={() => void connect()}
                  disabled={connecting}
                >
                  {connecting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Connecting…
                    </>
                  ) : (
                    "Connect"
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
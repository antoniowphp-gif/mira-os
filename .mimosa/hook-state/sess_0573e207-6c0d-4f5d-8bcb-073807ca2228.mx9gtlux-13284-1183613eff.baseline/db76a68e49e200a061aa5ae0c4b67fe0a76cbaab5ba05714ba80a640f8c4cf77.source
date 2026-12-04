/**
 * Wire types for SSH remote connections — the only remote transport this fork
 * ships. SFTP is not a separate connection type: it rides the same SSH session
 * for file transfer (ZCode's model), so the UI must never offer "SFTP" or
 * "FTP" as standalone peers of "SSH".
 *
 * Secrets never cross back to the renderer. Requests carry them once on the
 * way in; responses only ever return the sanitized profile.
 */

export type RemoteSshProfile = {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  /** "password" | "privateKey" */
  authMethod: RemoteSshAuthMethod;
  /** Present only when authMethod === "privateKey". */
  privateKeyPath?: string;
  /** Last successful remote workspace path, for quick reconnect. */
  defaultRemotePath?: string;
  createdAt: string;
  updatedAt: string;
};

export type RemoteSshAuthMethod = "password" | "privateKey";

export type RemoteSshSaveProfileRequest = {
  /** Omit to create; pass to update in place. */
  id?: string;
  label?: string;
  host: string;
  port?: number;
  username: string;
  authMethod: RemoteSshAuthMethod;
  privateKeyPath?: string;
  defaultRemotePath?: string;
  password?: string;
  privateKeyPassphrase?: string;
};

export type RemoteSshSaveProfileResult = {
  profile: RemoteSshProfile;
  /**
   * False when the OS keychain was unavailable, so the secret was used for
   * this process only and will NOT survive a restart.
   */
  secretPersisted: boolean;
};

export type RemoteSshConnectRequest = {
  host: string;
  port?: number;
  username: string;
  authMethod: RemoteSshAuthMethod;
  password?: string;
  privateKeyPath?: string;
  privateKeyPassphrase?: string;
  /** Optional human label; defaults to `user@host`. */
  label?: string;
};

export type RemoteSshSessionState =
  | "connecting"
  | "connected"
  | "closed"
  | "error";

export type RemoteSshSessionInfo = {
  sessionId: string;
  profileId: string;
  label: string;
  host: string;
  port: number;
  username: string;
  state: RemoteSshSessionState;
  /** Remote `$HOME`, resolved after connect. */
  homeDir: string | null;
  connectedAt: string;
  lastError: string | null;
};

export type RemoteSshDirectoryEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string | null;
};

export type RemoteSshDirectoryListing = {
  path: string;
  parentPath: string | null;
  entries: RemoteSshDirectoryEntry[];
};

export type RemoteSshExecResult = {
  stdout: string;
  stderr: string;
  exitCode: number | null;
};

/**
 * Renderer-facing channels only. Deliberately NO generic "exec" channel: a
 * renderer that can hand an arbitrary command line to a remote host is an
 * unmediated remote-code-execution surface. Command execution stays inside main
 * (session setup, path checks) and, for the agent, on an explicit transport
 * owned by the runtime — never an open IPC pipe.
 */
export const REMOTE_SSH_CHANNELS = {
  listProfiles: "remote-ssh:list-profiles",
  saveProfile: "remote-ssh:save-profile",
  deleteProfile: "remote-ssh:delete-profile",
  connect: "remote-ssh:connect",
  disconnect: "remote-ssh:disconnect",
  listSessions: "remote-ssh:list-sessions",
  sessionChanged: "remote-ssh:session-changed",
  listDirectory: "remote-ssh:list-directory",
  /**
   * Commit the chosen working directory for a session. Separate from
   * `listDirectory` on purpose: browsing must not move the agent's cwd, or
   * looking around the host would silently change where the agent runs.
   */
  selectWorkspacePath: "remote-ssh:select-workspace-path",
  /**
   * Re-open the connection a persisted binding points at, using the saved
   * profile's credentials from the OS keychain.
   *
   * Called on app start so a workspace that lives on a host comes back without
   * the user re-typing anything: the binding survives a restart, but the socket
   * never does, and a bound conversation with no connection cannot run.
   */
  reconnect: "remote-ssh:reconnect",
} as const;
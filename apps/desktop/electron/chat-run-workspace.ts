export interface RemoteChatWorkspaceOrigin {
  profileKey: string;
  workspacePath: string;
}

/** Only an explicitly remote conversation may use its connected workspace. */
export async function resolveChatRunWorkspace<T extends { profileKey: string; agentCwd: string }>(
  remoteExpected: boolean | undefined,
  expectedOrigin: RemoteChatWorkspaceOrigin | undefined,
  resolveRemote: (origin?: RemoteChatWorkspaceOrigin) => Promise<T | null>,
): Promise<T | null> {
  if (remoteExpected !== true) return null;
  const remote = await resolveRemote(expectedOrigin);
  if (remote && (
    !expectedOrigin ||
    remote.profileKey !== expectedOrigin.profileKey ||
    remote.agentCwd !== expectedOrigin.workspacePath
  )) {
    throw new Error("The connected remote workspace does not match this conversation. Reconnect to its workspace before sending.");
  }
  return remote;
}

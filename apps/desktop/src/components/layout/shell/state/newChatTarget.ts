import { atomWithStorage } from "jotai/utils";
import type { RemoteSessionOrigin, RemoteSshBinding } from "./remoteWorkspace";

export type NewChatTarget = "local" | "remote";
export type LastChatTarget =
  | { kind: "local" }
  | ({ kind: "remote" } & RemoteSessionOrigin);

/** Updated after the first message of a new workspace chat is accepted. */
export const lastChatTargetsAtom = atomWithStorage<Record<string, LastChatTarget>>(
  "miraos-last-chat-targets-v1",
  {},
);

type ChatCandidate = {
  session_id: string;
  created_at: string;
  parent_session_id: string | null;
  owning_app_id?: string | null;
  created_by: string | null;
  archived_at: string | null;
};

/** Seed existing installations from the most recently created workspace chat. */
export function inferLastChatTarget(
  sessions: readonly ChatCandidate[],
  binding: RemoteSshBinding | null,
  origins: Record<string, RemoteSessionOrigin>,
): LastChatTarget | undefined {
  const latest = sessions
    .filter((session) =>
      !session.archived_at && !session.parent_session_id && !session.owning_app_id &&
      (!session.created_by || session.created_by === "workspace_user") &&
      Number.isFinite(Date.parse(session.created_at)),
    )
    .reduce<ChatCandidate | undefined>((current, session) =>
      !current || Date.parse(session.created_at) > Date.parse(current.created_at)
        ? session
        : current,
    undefined);
  if (!latest) return undefined;
  const origin = origins[latest.session_id] ??
    (binding?.sessionIds.includes(latest.session_id) && binding.workspacePath
      ? { profileKey: binding.profileKey, workspacePath: binding.workspacePath }
      : undefined);
  return origin ? { kind: "remote", ...origin } : { kind: "local" };
}

/** A remembered remote chat must never silently turn into a local chat. */
export function resolveNewChatTarget(
  last: LastChatTarget | undefined,
  binding: Pick<RemoteSshBinding, "profileKey" | "workspacePath"> | null,
  connectedProfileId: string | null,
): NewChatTarget | null {
  if (!last || last.kind === "local") return "local";
  if (
    !binding ||
    !binding.workspacePath ||
    binding.profileKey !== last.profileKey ||
    binding.workspacePath !== last.workspacePath ||
    connectedProfileId !== last.profileKey
  ) return null;
  return "remote";
}

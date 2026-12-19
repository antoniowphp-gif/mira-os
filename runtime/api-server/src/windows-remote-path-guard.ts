/**
 * Guards that keep POSIX/remote workspace paths from being silently resolved
 * against the local Windows drive root.
 *
 * On Windows, Node treats a leading "/" as the root of the CURRENT DRIVE:
 * `path.resolve("/root")` is `C:\root`, and `/home2/x` becomes `C:\home2\x`.
 * A remote SSH workspace uses paths like `/root`, `/home` and `/home2/...` on
 * the VPS. If such a path reaches a local `fs` call (a dropped SSH binding, a
 * subagent, a runtime tool), it creates a fake tree under C:\ instead of
 * failing — exactly the mirror directories this guard prevents.
 */

export function isPosixAbsoluteLocalPathOnWindows(
  value: unknown,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform !== "win32") {
    return false;
  }
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed || !trimmed.startsWith("/")) {
    return false;
  }
  // "//server/share" is a UNC path, not a drive-relative POSIX path.
  return !trimmed.startsWith("//");
}

export function windowsRemotePathLocalErrorMessage(value: string): string {
  return (
    `Blocked local Windows filesystem access for remote POSIX path "${value}". ` +
    "Remote workspaces must operate over SSH/SFTP only. Reconnect the remote SSH " +
    "session (or use a local Windows path with a drive letter, e.g. D:\\project\\file.ts)."
  );
}

export function assertNoLocalWindowsRemotePath(
  value: unknown,
  platform: NodeJS.Platform = process.platform,
): void {
  if (!isPosixAbsoluteLocalPathOnWindows(value, platform)) {
    return;
  }
  throw new Error(windowsRemotePathLocalErrorMessage(String(value)));
}

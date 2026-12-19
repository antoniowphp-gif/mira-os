import assert from "node:assert/strict";
import test from "node:test";

import {
  assertNoLocalWindowsRemotePath,
  isPosixAbsoluteLocalPathOnWindows,
  windowsRemotePathLocalErrorMessage,
} from "./windows-remote-path-guard.js";

test("detects POSIX absolute paths on Windows but not drive or UNC paths", () => {
  assert.equal(isPosixAbsoluteLocalPathOnWindows("/root", "win32"), true);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("/home2/hostclube", "win32"), true);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("  /home/x  ", "win32"), true);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("C:\\root", "win32"), false);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("D:/cli-agente", "win32"), false);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("//server/share", "win32"), false);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("relative/path", "win32"), false);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("/root", "linux"), false);
  assert.equal(isPosixAbsoluteLocalPathOnWindows("/root", "darwin"), false);
});

test("assertNoLocalWindowsRemotePath throws only for POSIX paths on Windows", () => {
  assert.doesNotThrow(() => assertNoLocalWindowsRemotePath("/root", "linux"));
  assert.doesNotThrow(() => assertNoLocalWindowsRemotePath("C:\\root", "win32"));
  assert.throws(
    () => assertNoLocalWindowsRemotePath("/home/foo.php", "win32"),
    (error: unknown) =>
      error instanceof Error &&
      error.message === windowsRemotePathLocalErrorMessage("/home/foo.php"),
  );
});

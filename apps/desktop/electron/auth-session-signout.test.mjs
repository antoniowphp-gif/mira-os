import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mainSourcePath = path.join(__dirname, "main.ts");

/** The body of the `auth:signOut` IPC handler. */
function signOutHandler(source) {
  const start = source.indexOf('handleTrustedIpc("auth:signOut"');
  assert.notEqual(start, -1, 'auth:signOut handler not found in main.ts');
  const next = source.indexOf("handleTrustedIpc(", start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

test("signing out clears every piece of persisted auth state", async () => {
  const handler = signOutHandler(
    (await readFile(mainSourcePath, "utf8")).replace(/\r\n/g, "\n"),
  );

  assert.match(handler, /if \(authCookieHeader\(\)\)/);
  assert.match(handler, /await requireAuthClient\(\)\.signOut\(\)/);
  assert.match(handler, /localProfileService\(\)\.signOut\(\)/);
  assert.match(handler, /\}\s*finally\s*\{/);
  assert.match(handler, /clearPersistedAuthCookie\(\)/);
  assert.match(handler, /clearPlaintextAuthCache\(\)/);
  assert.match(handler, /await clearManagedMiraOSDefaultSelection\("auth_sign_out"\)/);
  assert.match(handler, /emitAuthUserUpdated\(null\)/);
});

test("signing out revokes control-plane-managed runtime binding secrets", async () => {
  const handler = signOutHandler(
    (await readFile(mainSourcePath, "utf8")).replace(/\r\n/g, "\n"),
  );

  // Only managed bindings carry secrets the desktop issued, so the revoke is
  // conditional — but it must still be reached from the sign-out path.
  assert.match(handler, /runtimeConfigIsControlPlaneManaged\(runtimeConfig\)/);
  assert.match(handler, /await clearRuntimeBindingSecrets\("auth_sign_out"\)/);
});

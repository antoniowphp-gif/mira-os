import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSshConnectOptions,
  describeSshError,
  resolveRemotePath,
} from "./remote-ssh-session.js";

test("password auth sends the password and never enables keyboard-interactive", () => {
  const options = buildSshConnectOptions({
    host: "example.com",
    port: 2222,
    username: "deploy",
    authMethod: "password",
    password: "s3cret",
  });

  assert.equal(options.host, "example.com");
  assert.equal(options.port, 2222);
  assert.equal(options.username, "deploy");
  assert.equal(options.password, "s3cret");
  assert.equal(options.tryKeyboard, false);
  assert.equal("privateKey" in options, false);
});

test("private key auth passes the key and only includes a passphrase when set", () => {
  const key = Buffer.from("-----BEGIN OPENSSH PRIVATE KEY-----");

  const withPassphrase = buildSshConnectOptions(
    {
      host: "example.com",
      port: 22,
      username: "deploy",
      authMethod: "privateKey",
      privateKeyPassphrase: "unlock",
    },
    key,
  );
  assert.equal(withPassphrase.privateKey, key);
  assert.equal(withPassphrase.passphrase, "unlock");
  assert.equal("password" in withPassphrase, false);

  const withoutPassphrase = buildSshConnectOptions(
    {
      host: "example.com",
      port: 22,
      username: "deploy",
      authMethod: "privateKey",
    },
    key,
  );
  assert.equal("passphrase" in withoutPassphrase, false);
});

test("an invalid or missing port falls back to 22 instead of failing the handshake", () => {
  for (const port of [0, -1, Number.NaN, 70_000]) {
    const options = buildSshConnectOptions({
      host: "example.com",
      port,
      username: "deploy",
      authMethod: "password",
      password: "x",
    });
    assert.equal(options.port, 22, `port ${String(port)} should default to 22`);
  }
});

test("resolveRemotePath treats empty and tilde as home and expands only a leading tilde", () => {
  assert.equal(resolveRemotePath("/home/ana", ""), "/home/ana");
  assert.equal(resolveRemotePath("/home/ana", "   "), "/home/ana");
  assert.equal(resolveRemotePath("/home/ana", "~"), "/home/ana");
  assert.equal(resolveRemotePath("/home/ana", "~/proj"), "/home/ana/proj");
  assert.equal(resolveRemotePath("/home/ana/", "~/proj"), "/home/ana/proj");
  assert.equal(resolveRemotePath("/home/ana", "/var/www"), "/var/www");
  // A tilde mid-string is a literal character, not a home reference.
  assert.equal(resolveRemotePath("/home/ana", "/tmp/a~b"), "/tmp/a~b");
  // No resolved home must not produce a relative path like "/proj".
  assert.equal(resolveRemotePath("", "~/proj"), "/proj");
});

test("auth failures read as guidance, not as raw ssh2 internals", () => {
  assert.match(
    describeSshError(
      new Error("All configured authentication methods failed"),
    ),
    /rejected the credentials/i,
  );
  assert.match(
    describeSshError(new Error("Cannot parse privateKey: bad format")),
    /private key could not be read/i,
  );

  const dnsFailure = Object.assign(new Error("getaddrinfo ENOTFOUND"), {
    code: "ENOTFOUND",
  });
  assert.match(describeSshError(dnsFailure), /host not found/i);

  const refused = Object.assign(new Error("connect ECONNREFUSED"), {
    code: "ECONNREFUSED",
  });
  assert.match(describeSshError(refused), /connection refused/i);

  assert.match(
    describeSshError(new Error("Timed out while waiting for handshake")),
    /did not answer in time/i,
  );
});

test("an unrecognised error keeps its own message rather than being swallowed", () => {
  assert.equal(describeSshError(new Error("something odd")), "something odd");
  assert.equal(describeSshError(undefined), "SSH connection failed.");
});
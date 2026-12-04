/**
 * Local store for SSH connection profiles and their secrets.
 *
 * Two files under userData:
 *   remote-ssh-profiles.json  — non-secret profile metadata (safe to read)
 *   remote-ssh-secrets.json   — password / passphrase blobs
 *
 * Secrets are encrypted with Electron's `safeStorage` (OS keychain-backed).
 * When the OS store is unavailable — Linux without libsecret/kwallet, or a dev
 * box with a broken keychain — we REFUSE to persist the secret rather than
 * writing a password in plaintext. The connection still works for the current
 * session; only the "remember it" part degrades, and the caller is told.
 */

import path from "node:path";
import { safeStorage } from "electron";

import {
  readJsonStateFile,
  writeJsonStateFileAtomically,
} from "./json-state-file.js";
import type {
  RemoteSshAuthMethod,
  RemoteSshProfile,
  RemoteSshSaveProfileRequest,
  RemoteSshSaveProfileResult,
} from "../shared/remote-ssh-protocol.js";

const PROFILES_FILE = "remote-ssh-profiles.json";
const SECRETS_FILE = "remote-ssh-secrets.json";

type StoredSecrets = Record<string, string>;

export type SshSecret = {
  password?: string;
  privateKeyPassphrase?: string;
};

/** @deprecated kept for internal call sites; mirrors the shared wire type. */
export type SaveProfileInput = RemoteSshSaveProfileRequest;
export type SaveProfileResult = RemoteSshSaveProfileResult;

function profileId(host: string, username: string, port: number): string {
  return `${username}@${host}:${port}`;
}

function normalizePort(value: unknown): number {
  const port = typeof value === "number" ? Math.trunc(value) : Number.NaN;
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
    return 22;
  }
  return port;
}

function requireText(value: unknown, field: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    throw new Error(`${field} is required.`);
  }
  return text;
}

export class RemoteSshProfileStore {
  private readonly profilesPath: string;
  private readonly secretsPath: string;

  constructor(userDataPath: string) {
    this.profilesPath = path.join(userDataPath, PROFILES_FILE);
    this.secretsPath = path.join(userDataPath, SECRETS_FILE);
  }

  private async readProfiles(): Promise<RemoteSshProfile[]> {
    const raw = await readJsonStateFile<unknown>(this.profilesPath, []);
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((entry): entry is RemoteSshProfile => {
      if (!entry || typeof entry !== "object") {
        return false;
      }
      const candidate = entry as Record<string, unknown>;
      return (
        typeof candidate.id === "string" &&
        typeof candidate.host === "string" &&
        typeof candidate.username === "string"
      );
    });
  }

  private async readSecrets(): Promise<StoredSecrets> {
    const raw = await readJsonStateFile<unknown>(this.secretsPath, {});
    return raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as StoredSecrets)
      : {};
  }

  async listProfiles(): Promise<RemoteSshProfile[]> {
    const profiles = await this.readProfiles();
    return profiles.sort((left, right) =>
      left.label.localeCompare(right.label),
    );
  }

  async getProfile(id: string): Promise<RemoteSshProfile | null> {
    const profiles = await this.readProfiles();
    return profiles.find((profile) => profile.id === id) ?? null;
  }

  async saveProfile(input: SaveProfileInput): Promise<SaveProfileResult> {
    const host = requireText(input.host, "Host");
    const username = requireText(input.username, "Username");
    const port = normalizePort(input.port);
    const authMethod: RemoteSshAuthMethod =
      input.authMethod === "privateKey" ? "privateKey" : "password";
    const privateKeyPath =
      authMethod === "privateKey"
        ? requireText(input.privateKeyPath, "Private key path")
        : undefined;
    if (authMethod === "password" && !input.password && !input.id) {
      throw new Error("Password is required.");
    }

    const profiles = await this.readProfiles();
    const existing = input.id
      ? profiles.find((profile) => profile.id === input.id)
      : undefined;
    const now = new Date().toISOString();
    const id =
      existing?.id ?? input.id ?? profileId(host, username, port);

    const profile: RemoteSshProfile = {
      id,
      label: input.label?.trim() || `${username}@${host}`,
      host,
      port,
      username,
      authMethod,
      ...(privateKeyPath ? { privateKeyPath } : {}),
      ...(input.defaultRemotePath
        ? { defaultRemotePath: input.defaultRemotePath }
        : existing?.defaultRemotePath
          ? { defaultRemotePath: existing.defaultRemotePath }
          : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const next = existing
      ? profiles.map((entry) => (entry.id === id ? profile : entry))
      : [...profiles, profile];
    await writeJsonStateFileAtomically(this.profilesPath, next);

    const secretPersisted = await this.writeSecret(id, {
      password: input.password,
      privateKeyPassphrase: input.privateKeyPassphrase,
    });

    return { profile, secretPersisted };
  }

  /**
   * Persist the secret for a profile. Returns false when encryption is not
   * available, in which case NOTHING is written — a plaintext password on disk
   * is worse than asking again next launch.
   */
  private async writeSecret(id: string, secret: SshSecret): Promise<boolean> {
    const hasSecret = Boolean(secret.password || secret.privateKeyPassphrase);
    if (!hasSecret) {
      return true;
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return false;
    }
    const secrets = await this.readSecrets();
    const payload: SshSecret = {
      ...(secret.password ? { password: secret.password } : {}),
      ...(secret.privateKeyPassphrase
        ? { privateKeyPassphrase: secret.privateKeyPassphrase }
        : {}),
    };
    secrets[id] = safeStorage.encryptString(JSON.stringify(payload)).toString(
      "base64",
    );
    await writeJsonStateFileAtomically(this.secretsPath, secrets);
    return true;
  }

  async readSecret(id: string): Promise<SshSecret> {
    const secrets = await this.readSecrets();
    const blob = secrets[id];
    if (!blob) {
      return {};
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return {};
    }
    try {
      const decrypted = safeStorage.decryptString(Buffer.from(blob, "base64"));
      const parsed = JSON.parse(decrypted) as unknown;
      return parsed && typeof parsed === "object"
        ? (parsed as SshSecret)
        : {};
    } catch {
      // A rotated keychain key makes old blobs unreadable. Treat it as "no
      // secret" so the user is prompted instead of getting an opaque failure.
      return {};
    }
  }

  async deleteProfile(id: string): Promise<boolean> {
    const profiles = await this.readProfiles();
    const next = profiles.filter((profile) => profile.id !== id);
    if (next.length === profiles.length) {
      return false;
    }
    await writeJsonStateFileAtomically(this.profilesPath, next);

    const secrets = await this.readSecrets();
    if (secrets[id]) {
      delete secrets[id];
      await writeJsonStateFileAtomically(this.secretsPath, secrets);
    }
    return true;
  }

  async rememberRemotePath(id: string, remotePath: string): Promise<void> {
    const profiles = await this.readProfiles();
    const index = profiles.findIndex((profile) => profile.id === id);
    if (index < 0) {
      return;
    }
    profiles[index] = {
      ...profiles[index]!,
      defaultRemotePath: remotePath,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonStateFileAtomically(this.profilesPath, profiles);
  }
}
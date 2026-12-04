import { pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface LocalProfile {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredLocalProfile extends LocalProfile {
  passwordSalt: string;
  passwordVerifier: string;
  signedIn: boolean;
}

interface LocalProfileStore {
  profile?: StoredLocalProfile;
}

export interface LocalProfileInput {
  name: string;
  email: string;
  password: string;
}

export interface LocalProfileCredentials {
  email: string;
  password: string;
}

const PROFILE_FILE_NAME = "miraos-local-profile.json";
const PASSWORD_ITERATIONS = 120_000;

function normalizeInput(input: LocalProfileInput): LocalProfileInput {
  return {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    password: input.password,
  };
}

function validateInput(input: LocalProfileInput): void {
  if (input.name.length < 2) throw new Error("Enter your name.");
  if (!/^\S+@\S+\.\S+$/.test(input.email)) {
    throw new Error("Enter a valid email address.");
  }
  if (input.password.length < 8) {
    throw new Error("Use a password with at least 8 characters.");
  }
}

function derivePasswordVerifier(password: string, salt: Buffer): string {
  return pbkdf2Sync(password, salt, PASSWORD_ITERATIONS, 32, "sha256").toString(
    "hex",
  );
}

function publicProfile(profile: StoredLocalProfile): LocalProfile {
  const { passwordSalt: _salt, passwordVerifier: _verifier, ...safe } = profile;
  return safe;
}

export class LocalProfileStoreService {
  private readonly filePath: string;

  constructor(userDataPath: string) {
    this.filePath = path.join(userDataPath, PROFILE_FILE_NAME);
  }

  getProfile(): LocalProfile | null {
    const stored = this.readStore().profile;
    return stored?.signedIn ? publicProfile(stored) : null;
  }

  createProfile(rawInput: LocalProfileInput): LocalProfile {
    const input = normalizeInput(rawInput);
    validateInput(input);
    const current = this.readStore().profile;
    if (current) throw new Error("A local profile already exists.");
    return this.writeProfile(input);
  }

  signIn(rawInput: LocalProfileCredentials): LocalProfile {
    const profile = this.readStore().profile;
    if (!profile) throw new Error("Create a local profile first.");
    const email = rawInput.email.trim().toLowerCase();
    const salt = Buffer.from(profile.passwordSalt, "base64");
    const verifier = derivePasswordVerifier(rawInput.password, salt);
    if (email !== profile.email || verifier !== profile.passwordVerifier) {
      throw new Error("The email or password is incorrect.");
    }
    profile.signedIn = true;
    this.writeStore({ profile });
    return publicProfile(profile);
  }

  signOut(): void {
    const store = this.readStore();
    if (!store.profile) return;
    store.profile.signedIn = false;
    this.writeStore(store);
  }

  clearProfile(): void {
    if (existsSync(this.filePath)) writeFileSync(this.filePath, "{}\n", "utf8");
  }

  private writeProfile(input: LocalProfileInput): LocalProfile {
    const now = new Date().toISOString();
    const salt = randomBytes(16);
    const stored: StoredLocalProfile = {
      id: `local:${randomUUID()}`,
      name: input.name,
      email: input.email,
      createdAt: now,
      updatedAt: now,
      passwordSalt: salt.toString("base64"),
      passwordVerifier: derivePasswordVerifier(input.password, salt),
      signedIn: true,
    };
    this.writeStore({ profile: stored });
    return publicProfile(stored);
  }

  private writeStore(store: LocalProfileStore): void {
    writeFileSync(this.filePath, `${JSON.stringify(store, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  }

  private readStore(): LocalProfileStore {
    if (!existsSync(this.filePath)) return {};
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as LocalProfileStore;
      if (!parsed || typeof parsed !== "object" || !parsed.profile) return {};
      if (typeof parsed.profile.signedIn !== "boolean") parsed.profile.signedIn = false;
      return parsed;
    } catch {
      return {};
    }
  }
}

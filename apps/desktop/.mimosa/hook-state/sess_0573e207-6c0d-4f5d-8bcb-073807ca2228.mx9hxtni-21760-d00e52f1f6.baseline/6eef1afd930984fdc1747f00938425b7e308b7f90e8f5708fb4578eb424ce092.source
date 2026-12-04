import { useCallback, useEffect, useState } from "react";

export const AUTH_BASE_URL = "";
export const AUTH_SIGN_IN_URL = "";
export const AUTH_PROTOCOL_SCHEME = "miraos-local";
export const DEFAULT_MODEL_PROXY_BASE_URL = "";
export const DEFAULT_RUNTIME_MODEL = "";

export interface AuthUser {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  timezone?: string | null;
  [key: string]: unknown;
}

export interface AuthSession {
  user: AuthUser;
}

interface DesktopAuthSessionState {
  data: AuthSession | null;
  isPending: boolean;
  error: Error | null;
  /** Whether AUTH_BASE_URL points to a reachable backend. */
  hostedConfigured: boolean;
  /** Whether a hosted (Better-Auth) session cookie exists. */
  hasHostedSession: boolean;
  refetch: () => Promise<void>;
  requestAuth: () => Promise<void>;
  createProfile: (input: { name: string; email: string; password: string }) => Promise<void>;
  signInLocal: (input: { email: string; password: string }) => Promise<void>;
  signOut: () => Promise<void>;
}

function normalizeErrorMessage(error: unknown): Error {
  return error instanceof Error ? error : new Error("Local authentication failed.");
}

function toSession(user: AuthUser | null): AuthSession | null {
  return user ? { user } : null;
}

let cachedAuthUser: AuthUser | null | undefined = undefined;

export function useDesktopAuthSession(): DesktopAuthSessionState {
  const [data, setData] = useState<AuthSession | null>(() =>
    cachedAuthUser === undefined ? null : toSession(cachedAuthUser),
  );
  const [isPending, setIsPending] = useState(cachedAuthUser === undefined);
  const [error, setError] = useState<Error | null>(null);
  const [hostedConfigured, setHostedConfigured] = useState(false);
  const [hasHostedSession, setHasHostedSession] = useState(false);

  const refetch = useCallback(async () => {
    setIsPending(true);
    try {
      const [user, hostedState] = await Promise.all([
        window.electronAPI.auth.getUser(),
        window.electronAPI.auth.getHostedSessionState(),
      ]);
      cachedAuthUser = user;
      setData(toSession(user));
      setHostedConfigured(hostedState.configured);
      setHasHostedSession(hostedState.hasSession);
      setError(null);
    } catch (nextError) {
      setError(normalizeErrorMessage(nextError));
    } finally {
      setIsPending(false);
    }
  }, []);

  const createProfile = useCallback(async (input: { name: string; email: string; password: string }) => {
    setError(null);
    const user = await window.electronAPI.auth.createProfile(input);
    cachedAuthUser = user;
    setData(toSession(user));
    setIsPending(false);
  }, []);

  const signInLocal = useCallback(async (input: { email: string; password: string }) => {
    setError(null);
    const user = await window.electronAPI.auth.signInLocal(input);
    cachedAuthUser = user;
    setData(toSession(user));
    setIsPending(false);
  }, []);

  const requestAuth = useCallback(async () => {
    throw new Error("Use the local profile form to continue.");
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    await window.electronAPI.auth.signOut();
    cachedAuthUser = null;
    setData(null);
    setIsPending(false);
  }, []);

  useEffect(() => {
    if (cachedAuthUser === undefined) void refetch();

    const unsubscribeAuthenticated = window.electronAPI.auth.onAuthenticated((user) => {
      cachedAuthUser = user;
      setData(toSession(user));
      setError(null);
      setIsPending(false);
    });
    const unsubscribeUserUpdated = window.electronAPI.auth.onUserUpdated((user) => {
      cachedAuthUser = user;
      setData(toSession(user));
      setError(null);
      setIsPending(false);
    });
    const unsubscribeAuthError = window.electronAPI.auth.onError((context) => {
      setError(new Error(context.message || "Local authentication failed."));
      setIsPending(false);
    });

    return () => {
      unsubscribeAuthenticated();
      unsubscribeUserUpdated();
      unsubscribeAuthError();
    };
  }, [refetch]);

  return {
    data,
    isPending,
    error,
    hostedConfigured,
    hasHostedSession,
    refetch,
    requestAuth,
    createProfile,
    signInLocal,
    signOut,
  };
}

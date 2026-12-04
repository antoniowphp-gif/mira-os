import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { Provider, createStore } from "jotai";
import { JSDOM } from "jsdom";

import type { RemoteSshSessionInfo } from "../../shared/remote-ssh-protocol";
import {
  remoteSshBindingAtom,
  remoteSshSessionAtom,
} from "../components/layout/shell/state/remoteWorkspace";
import { useRemoteSshWorkspace } from "./useRemoteSshWorkspace";

test("clears the renderer session when the SSH connection closes", async (t) => {
  const dom = new JSDOM("", { url: "http://localhost" });
  const previousWindow = Reflect.get(globalThis, "window");
  const previousDocument = Reflect.get(globalThis, "document");
  const previousActEnvironment = Reflect.get(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
  );
  let onSessionChange:
    | ((session: RemoteSshSessionInfo) => void)
    | undefined;

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: dom.window,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: dom.window.document,
  });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(dom.window, "electronAPI", {
    value: {
      remoteSsh: {
        listSessions: async () => [],
        onSessionChange: (
          listener: (session: RemoteSshSessionInfo) => void,
        ) => {
          onSessionChange = listener;
          return () => {
            onSessionChange = undefined;
          };
        },
      },
    },
  });

  const store = createStore();
  const connectedSession: RemoteSshSessionInfo = {
    sessionId: "ssh-session-1",
    profileId: "user@host:22",
    label: "Test server",
    host: "host",
    port: 22,
    username: "user",
    state: "connected",
    homeDir: "/home/user",
    connectedAt: "2026-01-01T00:00:00.000Z",
    lastError: null,
  };
  store.set(remoteSshSessionAtom, connectedSession);

  function Probe() {
    useRemoteSshWorkspace();
    return null;
  }

  const root = createRoot(dom.window.document.createElement("div"));
  t.after(async () => {
    await act(async () => {
      root.unmount();
    });
  });
  t.after(() => {
    dom.window.close();
    if (previousWindow === undefined) {
      Reflect.deleteProperty(globalThis, "window");
    } else {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: previousWindow,
      });
    }
    if (previousDocument === undefined) {
      Reflect.deleteProperty(globalThis, "document");
    } else {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: previousDocument,
      });
    }
    if (previousActEnvironment === undefined) {
      Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    } else {
      Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
        configurable: true,
        value: previousActEnvironment,
      });
    }
  });

  await act(async () => {
    root.render(
      createElement(
        Provider,
        { store },
        createElement(Probe),
      ),
    );
    await Promise.resolve();
  });

  assert.ok(onSessionChange, "the hook subscribes to main-process session events");
  await act(async () => {
    onSessionChange?.({ ...connectedSession, state: "closed" });
  });

  assert.equal(store.get(remoteSshSessionAtom), null);
});

test("clears only the binding and live session for the deleted profile", async (t) => {
  const dom = new JSDOM("", { url: "http://localhost" });
  const previousWindow = Reflect.get(globalThis, "window");
  const previousDocument = Reflect.get(globalThis, "document");
  const previousActEnvironment = Reflect.get(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
  );
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: dom.window,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: dom.window.document,
  });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(dom.window, "electronAPI", {
    value: {
      remoteSsh: {
        listSessions: async () => [],
        onSessionChange: () => () => {},
      },
    },
  });

  const store = createStore();
  const binding = {
    profileKey: "user@host:22",
    label: "Test server",
    host: "host",
    port: 22,
    username: "user",
    workspacePath: "/home/user/project",
    sessionIds: ["remote-chat-1"],
  };
  const session: RemoteSshSessionInfo = {
    sessionId: "ssh-session-1",
    profileId: binding.profileKey,
    label: binding.label,
    host: binding.host,
    port: binding.port,
    username: binding.username,
    state: "connected",
    homeDir: "/home/user",
    connectedAt: "2026-01-01T00:00:00.000Z",
    lastError: null,
  };
  store.set(remoteSshBindingAtom, binding);
  store.set(remoteSshSessionAtom, session);

  let workspace: ReturnType<typeof useRemoteSshWorkspace> | null = null;
  function Probe() {
    workspace = useRemoteSshWorkspace();
    return null;
  }

  const root = createRoot(dom.window.document.createElement("div"));
  t.after(async () => {
    await act(async () => {
      root.unmount();
    });
  });
  t.after(() => {
    dom.window.close();
    for (const [key, value] of [
      ["window", previousWindow],
      ["document", previousDocument],
      ["IS_REACT_ACT_ENVIRONMENT", previousActEnvironment],
    ] as const) {
      if (value === undefined) {
        Reflect.deleteProperty(globalThis, key);
      } else {
        Object.defineProperty(globalThis, key, {
          configurable: true,
          value,
        });
      }
    }
  });

  await act(async () => {
    root.render(
      createElement(
        Provider,
        { store },
        createElement(Probe),
      ),
    );
    await Promise.resolve();
  });

  assert.ok(workspace);
  const clearBindingForProfile = Object.getOwnPropertyDescriptor(
    workspace,
    "clearBindingForProfile",
  )?.value;
  assert.equal(typeof clearBindingForProfile, "function");

  await act(async () => {
    clearBindingForProfile("other@host:22");
  });
  assert.deepEqual(store.get(remoteSshBindingAtom), binding);
  assert.deepEqual(store.get(remoteSshSessionAtom), session);

  await act(async () => {
    clearBindingForProfile(binding.profileKey);
  });
  assert.equal(store.get(remoteSshBindingAtom), null);
  assert.equal(store.get(remoteSshSessionAtom), null);
});

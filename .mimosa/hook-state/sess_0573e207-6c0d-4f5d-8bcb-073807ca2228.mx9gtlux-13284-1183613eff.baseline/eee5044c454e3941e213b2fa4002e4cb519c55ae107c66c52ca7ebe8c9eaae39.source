import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { RuntimeStateStore } from "@miraos/runtime-state-store";

import { runStandaloneWorker } from "./worker.js";

test("standalone worker waits for API readiness and closes on SIGTERM", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "miraos-worker-test-"));
  const store = new RuntimeStateStore({
    dbPath: path.join(root, "runtime.db"),
    workspaceRoot: path.join(root, "workspace"),
  });
  const calls: string[] = [];
  const signalHandlers = new Map<"SIGINT" | "SIGTERM", () => void>();
  let resolveHandlersRegistered: (() => void) | null = null;
  const handlersRegistered = new Promise<void>((resolve) => {
    resolveHandlersRegistered = resolve;
  });
  const closeStore = store.close.bind(store);
  store.close = () => {
    calls.push("store.close");
    closeStore();
  };

  const runPromise = runStandaloneWorker({
    store,
    waitForApiSchemaReadiness: async () => {
      calls.push("api.ready");
    },
    queueWorker: {
      async start() {
        calls.push("worker.start");
      },
      wake() {},
      async close() {
        calls.push("worker.close");
      },
    },
    registerSignalHandler(signal, handler) {
      signalHandlers.set(signal, handler);
      if (signalHandlers.size === 2) {
        resolveHandlersRegistered?.();
      }
    },
  });

  try {
    await handlersRegistered;
    assert.deepEqual(calls, ["api.ready", "worker.start"]);

    signalHandlers.get("SIGTERM")?.();

    assert.equal(await runPromise, "SIGTERM");
    assert.deepEqual(calls, [
      "api.ready",
      "worker.start",
      "worker.close",
      "store.close",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

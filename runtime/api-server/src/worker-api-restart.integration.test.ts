import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { RuntimeStateStore } from "@miraos/runtime-state-store";

import { seedWorkspaceRecord } from "./__test-helpers__/seed-workspace.js";
import { buildRuntimeApiServer } from "./app.js";
import { RuntimeQueueWorker } from "./queue-worker.js";

const API_SERVER_ROOT = path.dirname(fileURLToPath(import.meta.url)).replace(
  `${path.sep}src`,
  "",
);

const CONTROLLED_WORKER_SOURCE = String.raw`
import { createInterface } from "node:readline";
import { RuntimeStateStore } from "@miraos/runtime-state-store";
import { RuntimeQueueWorker } from "./src/queue-worker.ts";

const store = new RuntimeStateStore({
  dbPath: process.env.MIRAOS_TEST_DB_PATH,
  workspaceRoot: process.env.MIRAOS_TEST_WORKSPACE_ROOT,
});
const mode = process.env.MIRAOS_TEST_WORKER_MODE;
const readline = createInterface({ input: process.stdin });
const waitForCommand = (expected) => new Promise((resolve) => {
  const onLine = (line) => {
    if (line.trim() === expected) {
      readline.off("line", onLine);
      resolve();
    }
  };
  readline.on("line", onLine);
});
const appendEvent = (record, sequence, eventType, payload) => {
  store.appendOutputEvent({
    workspaceId: record.workspaceId,
    sessionId: record.sessionId,
    inputId: record.inputId,
    sequence,
    eventType,
    payload,
  });
};
const worker = new RuntimeQueueWorker({
  store,
  claimedBy: "controlled-worker:" + process.pid,
  pollIntervalMs: 20,
  leaseSeconds: Number(process.env.MIRAOS_TEST_LEASE_SECONDS || 30),
  executeClaimedInput: async (record) => {
    appendEvent(record, 1, "run_started", { status: "running" });
    process.stdout.write("ACTIVE:" + record.sessionId + ":" + record.inputId + "\n");
    if (mode === "interrupted") {
      await new Promise(() => {});
      return;
    }
    await waitForCommand("CONTINUE");
    appendEvent(record, 2, "assistant_delta", { text: "continued after API restart" });
    process.stdout.write("CONTINUED:" + record.sessionId + ":" + record.inputId + "\n");
    await waitForCommand("FINISH");
    appendEvent(record, 3, "run_completed", { status: "completed" });
    store.updateInput({
      workspaceId: record.workspaceId,
      inputId: record.inputId,
      fields: { status: "DONE", claimedBy: null, claimedUntil: null },
    });
    store.updateRuntimeState({
      workspaceId: record.workspaceId,
      sessionId: record.sessionId,
      status: "IDLE",
      currentInputId: null,
      currentWorkerId: null,
      leaseUntil: null,
      heartbeatAt: null,
      lastError: null,
    });
    process.stdout.write("COMPLETE:" + record.sessionId + ":" + record.inputId + "\n");
  },
});
let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await worker.close();
  store.close();
  process.exit(0);
};
process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
await worker.start();
process.stdout.write("WORKER_READY\n");
`;

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "miraos-api-restart-"));
}

function createStore(root: string): RuntimeStateStore {
  return new RuntimeStateStore({
    dbPath: path.join(root, "runtime.db"),
    workspaceRoot: path.join(root, "workspace"),
  });
}

function spawnControlledWorker(
  root: string,
  mode: "controlled" | "interrupted",
  leaseSeconds = 30,
): {
  child: ChildProcess;
  output: { stdout: string; stderr: string };
  waitFor: (marker: string, timeoutMs?: number) => Promise<void>;
} {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", CONTROLLED_WORKER_SOURCE],
    {
      cwd: API_SERVER_ROOT,
      env: {
        ...process.env,
        MIRAOS_TEST_DB_PATH: path.join(root, "runtime.db"),
        MIRAOS_TEST_WORKSPACE_ROOT: path.join(root, "workspace"),
        MIRAOS_TEST_WORKER_MODE: mode,
        MIRAOS_TEST_LEASE_SECONDS: String(leaseSeconds),
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const output = { stdout: "", stderr: "" };
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    output.stdout += chunk;
  });
  child.stderr?.on("data", (chunk: string) => {
    output.stderr += chunk;
  });

  return {
    child,
    output,
    async waitFor(marker, timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      while (!output.stdout.includes(marker)) {
        if (child.exitCode !== null || child.signalCode !== null) {
          throw new Error(
            `worker exited before ${marker}; stdout=${output.stdout}; stderr=${output.stderr}`,
          );
        }
        if (Date.now() >= deadline) {
          throw new Error(
            `timed out waiting for ${marker}; stdout=${output.stdout}; stderr=${output.stderr}`,
          );
        }
        await sleep(20);
      }
    },
  };
}

function buildExternalApi(store: RuntimeStateStore) {
  return buildRuntimeApiServer({
    store,
    queueWorker: null,
    durableMemoryWorker: null,
    cronWorker: null,
    mainSessionEventWorker: null,
    recallEmbeddingBackfillWorker: null,
    terminalSessionManager: null,
    enableAppHealthMonitor: false,
    enableDbMaintenance: false,
    startAppsOnReady: false,
  });
}

async function startExternalApi(store: RuntimeStateStore) {
  const app = buildExternalApi(store);
  await app.ready();
  await app.runtimeBootComplete();
  return app;
}

async function readApiEvents(
  app: Awaited<ReturnType<typeof startExternalApi>>,
  sessionId: string,
  inputId: string,
): Promise<Array<Record<string, unknown>>> {
  const response = await app.inject({
    method: "GET",
    url: `/api/v1/agent-sessions/${sessionId}/outputs/events?workspace_id=root&input_id=${inputId}`,
  });
  assert.equal(response.statusCode, 200);
  return response.json<{ items: Array<Record<string, unknown>> }>().items;
}

async function waitForChildExit(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
  });
}

test("active run continues through API restart with the same session and input", async () => {
  const originalWorkerMode = process.env.MIRAOS_QUEUE_WORKER_MODE;
  process.env.MIRAOS_QUEUE_WORKER_MODE = "external";
  const root = makeTempDir();
  let apiStore: RuntimeStateStore | null = createStore(root);
  let app: Awaited<ReturnType<typeof startExternalApi>> | null = null;
  let worker: ReturnType<typeof spawnControlledWorker> | null = null;

  try {
    const workspace = seedWorkspaceRecord(apiStore, {
      workspaceId: "root",
      name: "Root",
      harness: "pi",
      status: "active",
    });
    const input = apiStore.enqueueInput({
      workspaceId: workspace.id,
      sessionId: "session-main",
      payload: { text: "continue through an API restart" },
    });
    app = await startExternalApi(apiStore);
    worker = spawnControlledWorker(root, "controlled");
    await worker.waitFor("WORKER_READY");
    const activeMarker = `ACTIVE:${input.sessionId}:${input.inputId}`;
    await worker.waitFor(activeMarker);
    assert.deepEqual(
      (await readApiEvents(app, input.sessionId, input.inputId)).map((event) => event.event_type),
      ["run_started"],
    );

    await app.close();
    app = null;
    apiStore.close();
    apiStore = null;
    assert.equal(worker.child.exitCode, null);
    assert.equal(worker.child.signalCode, null);

    apiStore = createStore(root);
    app = await startExternalApi(apiStore);
    assert.equal(
      apiStore.getInput({ workspaceId: workspace.id, inputId: input.inputId })?.status,
      "CLAIMED",
    );

    let duplicateExecutions = 0;
    const competingWorker = new RuntimeQueueWorker({
      store: apiStore,
      claimedBy: "competing-worker",
      claimStaleHeartbeatMs: 10_000,
      executeClaimedInput: async () => {
        duplicateExecutions += 1;
      },
    });
    assert.equal(await competingWorker.processAvailableInputsOnce(), 0);
    assert.equal(duplicateExecutions, 0);
    await competingWorker.close();

    worker.child.stdin?.write("CONTINUE\n");
    const continuedMarker = `CONTINUED:${input.sessionId}:${input.inputId}`;
    await worker.waitFor(continuedMarker);
    worker.child.stdin?.write("FINISH\n");
    const completeMarker = `COMPLETE:${input.sessionId}:${input.inputId}`;
    await worker.waitFor(completeMarker);

    const events = await readApiEvents(app, input.sessionId, input.inputId);
    assert.deepEqual(
      events.map((event) => event.event_type),
      ["run_started", "assistant_delta", "run_completed"],
    );
    assert.ok(
      events.every(
        (event) =>
          event.session_id === input.sessionId && event.input_id === input.inputId,
      ),
    );
    assert.equal(
      apiStore.getInput({ workspaceId: workspace.id, inputId: input.inputId })?.status,
      "DONE",
    );

    const childExited = waitForChildExit(worker.child);
    worker.child.kill("SIGTERM");
    await childExited;
  } finally {
    if (app) {
      await app.close();
    }
    apiStore?.close();
    if (worker && worker.child.exitCode === null && worker.child.signalCode === null) {
      const childExited = waitForChildExit(worker.child);
      worker.child.kill("SIGKILL");
      await childExited;
    }
    if (originalWorkerMode === undefined) {
      delete process.env.MIRAOS_QUEUE_WORKER_MODE;
    } else {
      process.env.MIRAOS_QUEUE_WORKER_MODE = originalWorkerMode;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("worker restart fails an interrupted interactive input instead of replaying it", async () => {
  const root = makeTempDir();
  const store = createStore(root);
  let workerProcess: ReturnType<typeof spawnControlledWorker> | null = null;

  try {
    seedWorkspaceRecord(store, {
      workspaceId: "root",
      name: "Root",
      harness: "pi",
      status: "active",
    });
    const input = store.enqueueInput({
      workspaceId: "root",
      sessionId: "session-interrupted",
      payload: { text: "do not replay a possibly non-idempotent action" },
    });
    workerProcess = spawnControlledWorker(root, "interrupted", 1);
    await workerProcess.waitFor("WORKER_READY");
    await workerProcess.waitFor(`ACTIVE:${input.sessionId}:${input.inputId}`);

    const childExited = waitForChildExit(workerProcess.child);
    workerProcess.child.kill("SIGKILL");
    await childExited;

    await sleep(1_250);
    let executionsAfterRestart = 0;
    const restartedWorker = new RuntimeQueueWorker({
      store,
      claimedBy: "restarted-worker",
      leaseSeconds: 1,
      claimStaleHeartbeatMs: 1_000,
      executeClaimedInput: async () => {
        executionsAfterRestart += 1;
      },
    });
    await restartedWorker.processAvailableInputsOnce();

    assert.equal(executionsAfterRestart, 0);
    assert.equal(
      store.getInput({ workspaceId: input.workspaceId, inputId: input.inputId })?.status,
      "FAILED",
    );
    assert.equal(
      store
        .listOutputEvents({
          workspaceId: input.workspaceId,
          sessionId: input.sessionId,
          inputId: input.inputId,
        })
        .at(-1)?.eventType,
      "run_failed",
    );
    await restartedWorker.close();
  } finally {
    if (
      workerProcess &&
      workerProcess.child.exitCode === null &&
      workerProcess.child.signalCode === null
    ) {
      const childExited = waitForChildExit(workerProcess.child);
      workerProcess.child.kill("SIGKILL");
      await childExited;
    }
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

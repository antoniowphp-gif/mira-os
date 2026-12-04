import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { RuntimeStateStore } from "@miraos/runtime-state-store";

import { FilesystemMemoryService } from "./memory.js";
import {
  RuntimeQueueWorker,
  runtimeQueueWorkerClaimedBy,
  type QueueWorkerLike,
} from "./queue-worker.js";

type ShutdownSignal = "SIGINT" | "SIGTERM";

export interface StandaloneWorkerOptions {
  store?: RuntimeStateStore;
  queueWorker?: QueueWorkerLike;
  waitForApiSchemaReadiness?: () => Promise<void>;
  registerSignalHandler?: (
    signal: ShutdownSignal,
    handler: () => void,
  ) => void;
}

function defaultWorkspaceRoot(): string | undefined {
  const sandboxRoot = (process.env.HB_SANDBOX_ROOT ?? "").trim();
  return sandboxRoot ? path.join(sandboxRoot, "workspace") : undefined;
}

function runtimeApiBootStatusUrl(): string {
  const configuredHost = (
    process.env.SANDBOX_RUNTIME_API_HOST ??
    process.env.SANDBOX_AGENT_BIND_HOST ??
    "127.0.0.1"
  ).trim();
  const host =
    !configuredHost || configuredHost === "0.0.0.0" || configuredHost === "::"
      ? "127.0.0.1"
      : configuredHost;
  const port =
    process.env.SANDBOX_RUNTIME_API_PORT ??
    process.env.SANDBOX_AGENT_BIND_PORT ??
    process.env.PORT ??
    "3060";
  const formattedHost =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${formattedHost}:${port}/runtime/boot-status`;
}

async function waitForRuntimeApiSchemaReadiness(): Promise<void> {
  const url = runtimeApiBootStatusUrl();
  let lastNoticeAt = 0;
  console.info(`Waiting for runtime API schema readiness at ${url}`);

  while (true) {
    let status: string | null = null;
    let ready = false;
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(2_000),
      });
      status = `HTTP ${response.status}`;
      if (response.ok) {
        const payload: unknown = await response.json();
        if (
          payload !== null &&
          typeof payload === "object" &&
          !Array.isArray(payload)
        ) {
          const phase = (payload as Record<string, unknown>).phase;
          status =
            typeof phase === "string"
              ? `boot phase ${phase}`
              : status;
          ready = (payload as Record<string, unknown>).ready === true;
        }
      }
    } catch (error) {
      status = error instanceof Error ? error.message : String(error);
    }

    if (ready) {
      console.info("Runtime API schema is ready; starting standalone worker");
      return;
    }
    if (Date.now() - lastNoticeAt >= 30_000) {
      console.warn(`Runtime API is not ready yet (${status ?? "no response"})`);
      lastNoticeAt = Date.now();
    }
    await sleep(1_000);
  }
}

function waitForShutdownSignal(
  registerSignalHandler: NonNullable<StandaloneWorkerOptions["registerSignalHandler"]>,
): Promise<ShutdownSignal> {
  return new Promise((resolve) => {
    let receivedSignal = false;
    const handleSignal = (signal: ShutdownSignal) => {
      if (receivedSignal) {
        return;
      }
      receivedSignal = true;
      resolve(signal);
    };
    registerSignalHandler("SIGINT", () => handleSignal("SIGINT"));
    registerSignalHandler("SIGTERM", () => handleSignal("SIGTERM"));
  });
}

export async function runStandaloneWorker(
  options: StandaloneWorkerOptions = {},
): Promise<ShutdownSignal> {
  await (options.waitForApiSchemaReadiness ?? waitForRuntimeApiSchemaReadiness)();
  const store =
    options.store ??
    new RuntimeStateStore({
      workspaceRoot: defaultWorkspaceRoot(),
    });
  let queueWorker: QueueWorkerLike | null = options.queueWorker ?? null;

  try {
    queueWorker ??= new RuntimeQueueWorker({
      store,
      memoryService: new FilesystemMemoryService({
        workspaceRoot: store.workspaceRoot,
        resolveWorkspaceDir: (workspaceId) => store.workspaceDir(workspaceId),
        store,
      }),
      claimedBy: runtimeQueueWorkerClaimedBy(),
    });
    await queueWorker.start();
    const registerSignalHandler =
      options.registerSignalHandler ??
      ((signal, handler) => {
        process.once(signal, handler);
      });
    return await waitForShutdownSignal(registerSignalHandler);
  } finally {
    try {
      await queueWorker?.close();
    } finally {
      store.close();
    }
  }
}

function shutdownExitCode(signal: ShutdownSignal): number {
  return signal === "SIGINT" ? 130 : 143;
}

async function main(): Promise<void> {
  const signal = await runStandaloneWorker();
  process.exitCode = shutdownExitCode(signal);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error("Runtime queue worker failed", error);
    process.exitCode = 1;
  });
}

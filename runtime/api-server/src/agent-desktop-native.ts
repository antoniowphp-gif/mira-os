import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/**
 * In-process binding for the agent-desktop C ABI (`libagent_desktop_ffi`).
 *
 * Loaded through koffi (runtime FFI, no compilation step) instead of spawning
 * the `agent-desktop mcp` CLI, so desktop control costs one library load per
 * process rather than one child process per command.
 *
 * The prebuilt cdylib is NOT part of the `agent-desktop` npm package — it ships
 * as `agent-desktop-ffi-v<version>-<target>.{zip,tar.gz}` on the upstream
 * GitHub releases. `scripts/stage-agent-desktop-ffi.mjs` fetches and unpacks it
 * into `vendor/agent-desktop-ffi/lib/`; the runtime build copies that directory
 * next to the compiled `dist/` so resolution below finds it in a packaged app.
 */

const require = createRequire(import.meta.url);

export const AGENT_DESKTOP_FFI_ABI_MAJOR = 7;

export type AgentDesktopActionKind =
  | "Click"
  | "DoubleClick"
  | "RightClick"
  | "TripleClick"
  | "SetValue"
  | "SetFocus"
  | "Expand"
  | "Collapse"
  | "Select"
  | "Toggle"
  | "Check"
  | "Uncheck"
  | "Scroll"
  | "ScrollTo"
  | "PressKey"
  | "KeyDown"
  | "KeyUp"
  | "TypeText"
  | "Clear"
  | "Hover"
  | "Drag";

export const AGENT_DESKTOP_ACTION_KINDS: Record<AgentDesktopActionKind, number> = {
  Click: 0,
  DoubleClick: 1,
  RightClick: 2,
  TripleClick: 3,
  SetValue: 4,
  SetFocus: 5,
  Expand: 6,
  Collapse: 7,
  Select: 8,
  Toggle: 9,
  Check: 10,
  Uncheck: 11,
  Scroll: 12,
  ScrollTo: 13,
  PressKey: 14,
  KeyDown: 15,
  KeyUp: 16,
  TypeText: 17,
  Clear: 18,
  Hover: 19,
  Drag: 20,
};

export type AgentDesktopInteractionPolicy = "headless" | "focus_fallback" | "headed";

export const AGENT_DESKTOP_POLICIES: Record<AgentDesktopInteractionPolicy, number> = {
  headless: 0,
  focus_fallback: 1,
  headed: 2,
};

export type AgentDesktopSnapshotSurface =
  | "window"
  | "focused"
  | "menu"
  | "menubar"
  | "sheet"
  | "popover"
  | "alert"
  | "desktop"
  | "taskbar"
  | "system_tray"
  | "quick_settings"
  | "notification_center"
  | "toolbar"
  | "dock"
  | "spotlight"
  | "menu_bar_extras"
  | "system_tray_overflow"
  | "start_menu"
  | "action_center";

export const AGENT_DESKTOP_SNAPSHOT_SURFACES: Record<AgentDesktopSnapshotSurface, number> = {
  window: 0,
  focused: 1,
  menu: 2,
  menubar: 3,
  sheet: 4,
  popover: 5,
  alert: 6,
  desktop: 7,
  taskbar: 8,
  system_tray: 9,
  quick_settings: 10,
  notification_center: 11,
  toolbar: 12,
  dock: 13,
  spotlight: 14,
  menu_bar_extras: 15,
  system_tray_overflow: 16,
  start_menu: 17,
  action_center: 18,
};

export type AgentDesktopErrorCode =
  | "PERM_DENIED"
  | "ELEMENT_NOT_FOUND"
  | "APP_NOT_FOUND"
  | "ACTION_FAILED"
  | "ACTION_NOT_SUPPORTED"
  | "STALE_REF"
  | "WINDOW_NOT_FOUND"
  | "PLATFORM_NOT_SUPPORTED"
  | "TIMEOUT"
  | "INVALID_ARGS"
  | "NOTIFICATION_NOT_FOUND"
  | "INTERNAL"
  | "SNAPSHOT_NOT_FOUND"
  | "POLICY_DENIED"
  | "AMBIGUOUS_TARGET"
  | "APP_UNRESPONSIVE"
  | "SANDBOX_NOT_FOUND"
  | "UNKNOWN";

export const AGENT_DESKTOP_RESULT_CODES: Record<number, AgentDesktopErrorCode> = {
  0: "UNKNOWN",
  [-1]: "PERM_DENIED",
  [-2]: "ELEMENT_NOT_FOUND",
  [-3]: "APP_NOT_FOUND",
  [-4]: "ACTION_FAILED",
  [-5]: "ACTION_NOT_SUPPORTED",
  [-6]: "STALE_REF",
  [-7]: "WINDOW_NOT_FOUND",
  [-8]: "PLATFORM_NOT_SUPPORTED",
  [-9]: "TIMEOUT",
  [-10]: "INVALID_ARGS",
  [-11]: "NOTIFICATION_NOT_FOUND",
  [-12]: "INTERNAL",
  [-13]: "SNAPSHOT_NOT_FOUND",
  [-14]: "POLICY_DENIED",
  [-15]: "AMBIGUOUS_TARGET",
  [-16]: "APP_UNRESPONSIVE",
  [-17]: "SANDBOX_NOT_FOUND",
};

export class AgentDesktopNativeError extends Error {
  readonly code: AgentDesktopErrorCode;
  readonly resultCode: number;
  readonly suggestion: string | null;
  details: Record<string, unknown> | null;

  constructor(params: {
    code: AgentDesktopErrorCode;
    resultCode: number;
    message: string;
    suggestion?: string | null;
    details?: Record<string, unknown> | null;
  }) {
    super(params.message);
    this.name = "AgentDesktopNativeError";
    this.code = params.code;
    this.resultCode = params.resultCode;
    this.suggestion = params.suggestion ?? null;
    this.details = params.details ?? null;
  }
}

const LIBRARY_FILE_NAMES: Record<string, string> = {
  win32: "agent_desktop_ffi.dll",
  darwin: "libagent_desktop_ffi.dylib",
  linux: "libagent_desktop_ffi.so",
};

/** Upstream release target triple, used for the staged directory name. */
export function agentDesktopFfiTarget(
  platform: string = process.platform,
  architecture: string = process.arch,
): string | null {
  const key = `${platform}-${architecture}`;
  const targets: Record<string, string> = {
    "darwin-arm64": "aarch64-apple-darwin",
    "darwin-x64": "x86_64-apple-darwin",
    "linux-arm64": "aarch64-unknown-linux-gnu",
    "linux-x64": "x86_64-unknown-linux-gnu",
    "win32-arm64": "aarch64-pc-windows-msvc",
    "win32-x64": "x86_64-pc-windows-msvc",
  };
  return targets[key] ?? null;
}

function moduleDir(): string {
  return import.meta.dirname;
}

/**
 * Candidate locations for the staged cdylib, most-specific first:
 *   - MIRAOS_AGENT_DESKTOP_FFI_PATH        explicit override (file path or lib dir)
 *   - <pkg>/vendor/agent-desktop-ffi/lib   shipped beside the compiled dist/
 *   - <cwd>/vendor/agent-desktop-ffi/lib   runtime root layout
 *   - <repo>/vendor/agent-desktop-ffi-dl/unpacked/...  local dev download
 */
export function agentDesktopFfiCandidates(): string[] {
  const libraryFileName = LIBRARY_FILE_NAMES[process.platform];
  if (!libraryFileName) {
    return [];
  }

  const candidates: string[] = [];
  const explicit = process.env.MIRAOS_AGENT_DESKTOP_FFI_PATH?.trim();
  if (explicit) {
    candidates.push(
      existsSync(explicit) && path.extname(explicit) ? explicit : path.join(explicit, libraryFileName),
    );
  }

  const roots = [
    path.resolve(moduleDir(), ".."),
    path.resolve(moduleDir(), "..", ".."),
    process.cwd(),
  ];
  for (const root of roots) {
    candidates.push(path.join(root, "vendor", "agent-desktop-ffi", "lib", libraryFileName));
  }

  const target = agentDesktopFfiTarget();
  if (target) {
    const unpacked = path.resolve(
      moduleDir(),
      "..",
      "..",
      "..",
      "vendor",
      "agent-desktop-ffi-dl",
      "unpacked",
    );
    candidates.push(path.join(unpacked, `agent-desktop-ffi-v1.3.1-${target}`, "lib", libraryFileName));
  }

  return candidates;
}

export function resolveAgentDesktopFfiLibraryPath(): string | null {
  for (const candidate of agentDesktopFfiCandidates()) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

interface NativeBridge {
  libraryPath: string;
  abiVersion: number;
  createAdapter(): unknown;
  destroyAdapter(adapter: unknown): void;
  snapshot(
    adapter: unknown,
    options: {
      app?: string | null;
      surface: AgentDesktopSnapshotSurface;
      maxDepth?: number;
      interactiveOnly?: boolean;
      compact?: boolean;
    },
  ): Record<string, unknown>;
  executeByRef(
    adapter: unknown,
    refId: string,
    action: AgentDesktopAction,
    policy: AgentDesktopInteractionPolicy,
    timeoutMs: number,
  ): Record<string, unknown>;
  status(adapter: unknown): Record<string, unknown>;
  version(): Record<string, unknown>;
  getClipboard(adapter: unknown): Record<string, unknown>;
  setClipboard(adapter: unknown, text: string): unknown;
  freeString(pointer: unknown): void;
  lastError(resultCode: number): AgentDesktopNativeError;
}

export interface AgentDesktopAction {
  kind: AgentDesktopActionKind;
  text?: string | null;
  scroll?: { direction: "up" | "down" | "left" | "right"; amount: number } | null;
  key?: { key: string; modifiers?: Array<"meta" | "ctrl" | "alt" | "shift"> } | null;
  drag?: {
    from: { x: number; y: number };
    to: { x: number; y: number };
    durationMs?: number;
    dropDelayMs?: number;
  } | null;
}

const MODIFIER_CODES: Record<"meta" | "ctrl" | "alt" | "shift", number> = {
  meta: 0,
  ctrl: 1,
  alt: 2,
  shift: 3,
};

const DIRECTION_CODES: Record<"up" | "down" | "left" | "right", number> = {
  up: 0,
  down: 1,
  left: 2,
  right: 3,
};

interface KoffiModule {
  load(filePath: string): {
    func(signature: string): (...args: unknown[]) => unknown;
  };
  struct(name: string, fields: Record<string, unknown>): unknown;
  sizeof(type: unknown): number;
  decode(pointer: unknown, type: string, length: number): string;
}

let bridgeState: { bridge: NativeBridge | null; error: string | null } | null = null;

function readCString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string") {
    return value;
  }
  const koffi = require("koffi") as KoffiModule;
  return koffi.decode(value, "char", -1);
}

function jsonOrNull(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "string") {
    return null;
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function loadBridge(): NativeBridge {
  const libraryPath = resolveAgentDesktopFfiLibraryPath();
  if (!libraryPath) {
    throw new Error(
      `agent-desktop FFI library not found for ${process.platform}-${process.arch}. ` +
        `Run scripts/stage-agent-desktop-ffi.mjs or set MIRAOS_AGENT_DESKTOP_FFI_PATH.`,
    );
  }

  const koffi = require("koffi") as KoffiModule;
  const lib = koffi.load(libraryPath);

  // Distinct point types: koffi rejects re-registering a struct name.
  const dragFrom = koffi.struct("AdPoint_in", { x: "double", y: "double" });
  const dragTo = koffi.struct("AdPoint_out", { x: "double", y: "double" });
  const dragParams = koffi.struct("AdDragParams", {
    from: dragFrom,
    to: dragTo,
    duration_ms: "uint64_t",
    drop_delay_ms: "uint64_t",
  });
  const keyCombo = koffi.struct("AdKeyCombo", {
    key: "const char *",
    modifiers: "const int32_t *",
    modifier_count: "uint32_t",
  });
  const scrollParams = koffi.struct("AdScrollParams", {
    direction: "int32_t",
    amount: "uint32_t",
  });
  const action = koffi.struct("AdAction", {
    kind: "int32_t",
    text: "const char *",
    scroll: scrollParams,
    key: keyCombo,
    drag: dragParams,
  });
  if (koffi.sizeof(action) !== 96) {
    throw new Error(
      `agent-desktop AdAction layout mismatch: got ${koffi.sizeof(action)} bytes, header declares 96`,
    );
  }

  const adAbiVersion = lib.func("uint32_t ad_abi_version()");
  const adInit = lib.func("int32_t ad_init(uint32_t expected_major)");
  const adAdapterCreate = lib.func("void *ad_adapter_create()");
  const adAdapterDestroy = lib.func("void ad_adapter_destroy(void *adapter)");
  const adSnapshot = lib.func(
    "int32_t ad_snapshot(void *adapter, const char *app, int32_t surface, uint8_t max_depth, bool interactive_only, bool compact, _Out_ void **out)",
  );
  const adExecuteByRefTimeout = lib.func(
    "int32_t ad_execute_by_ref_timeout(void *adapter, const char *ref_id, AdAction *action, int32_t policy, int64_t timeout_ms, _Out_ void **out)",
  );
  const adStatus = lib.func("int32_t ad_status(void *adapter, _Out_ void **out)");
  const adVersion = lib.func("int32_t ad_version(_Out_ void **out)");
  const adGetClipboard = lib.func("int32_t ad_get_clipboard(void *adapter, _Out_ void **out)");
  const adSetClipboard = lib.func("int32_t ad_set_clipboard(void *adapter, const char *text)");
  const adFreeString = lib.func("void ad_free_string(void *s)");
  const adLastErrorCode = lib.func("int32_t ad_last_error_code()");
  const adLastErrorMessage = lib.func("const char *ad_last_error_message()");
  const adLastErrorSuggestion = lib.func("const char *ad_last_error_suggestion()");
  const adLastErrorDetails = lib.func("const char *ad_last_error_details()");

  const abiVersion = Number(adAbiVersion());
  const initResult = Number(adInit(AGENT_DESKTOP_FFI_ABI_MAJOR));
  if (initResult !== 0) {
    throw new Error(
      `agent-desktop FFI ABI mismatch: library reports major ${abiVersion}, ` +
        `expected ${AGENT_DESKTOP_FFI_ABI_MAJOR} (ad_init=${initResult})`,
    );
  }

  function takeOut(out: unknown[]): string | null {
    const value = out[0];
    if (value === null || value === undefined) {
      return null;
    }
    const text = readCString(value);
    adFreeString(value);
    out[0] = null;
    return text;
  }

  function lastError(resultCode: number): AgentDesktopNativeError {
    const code = AGENT_DESKTOP_RESULT_CODES[resultCode] ?? "UNKNOWN";
    const message = readCString(adLastErrorMessage()) ?? `agent-desktop call failed (${resultCode})`;
    return new AgentDesktopNativeError({
      code,
      resultCode: Number(adLastErrorCode() ?? resultCode),
      message,
      suggestion: readCString(adLastErrorSuggestion()),
      details: jsonOrNull(readCString(adLastErrorDetails())),
    });
  }

  function callJson(
    invoke: (out: unknown[]) => number,
    label: string,
  ): Record<string, unknown> {
    const out: unknown[] = [null];
    const resultCode = Number(invoke(out));
    const payload = takeOut(out);
    if (resultCode !== 0) {
      const error = lastError(resultCode);
      // Command-level failures still return an envelope; keep it on the error.
      if (payload) {
        error.details = { ...(error.details ?? {}), envelope: jsonOrNull(payload) };
      }
      throw error;
    }
    const parsed = jsonOrNull(payload);
    if (!parsed) {
      throw new AgentDesktopNativeError({
        code: "INTERNAL",
        resultCode: 0,
        message: `${label} returned an empty payload`,
      });
    }
    return parsed;
  }

  function toActionStruct(input: AgentDesktopAction): Record<string, unknown> {
    const modifiers = input.key?.modifiers ?? [];
    return {
      kind: AGENT_DESKTOP_ACTION_KINDS[input.kind],
      text: input.text ?? null,
      scroll: {
        direction: input.scroll ? DIRECTION_CODES[input.scroll.direction] : 0,
        amount: input.scroll?.amount ?? 0,
      },
      key: {
        key: input.key?.key ?? null,
        modifiers: modifiers.length
          ? modifiers.map((modifier) => MODIFIER_CODES[modifier])
          : null,
        modifier_count: modifiers.length,
      },
      drag: {
        from: { x: input.drag?.from.x ?? 0, y: input.drag?.from.y ?? 0 },
        to: { x: input.drag?.to.x ?? 0, y: input.drag?.to.y ?? 0 },
        duration_ms: input.drag?.durationMs ?? 0,
        drop_delay_ms: input.drag?.dropDelayMs ?? 0,
      },
    };
  }

  return {
    libraryPath,
    abiVersion,
    createAdapter: () => adAdapterCreate(),
    destroyAdapter: (adapter) => adAdapterDestroy(adapter),
    snapshot: (adapter, options) =>
      callJson(
        (out) =>
          adSnapshot(
            adapter,
            options.app ?? null,
            AGENT_DESKTOP_SNAPSHOT_SURFACES[options.surface],
            options.maxDepth ?? 0,
            options.interactiveOnly ?? true,
            options.compact ?? false,
            out,
          ) as never,
        "snapshot",
      ),
    executeByRef: (adapter, refId, input, policy, timeoutMs) =>
      callJson(
        (out) =>
          adExecuteByRefTimeout(
            adapter,
            refId,
            toActionStruct(input),
            AGENT_DESKTOP_POLICIES[policy],
            timeoutMs,
            out,
          ) as never,
        "execute_by_ref",
      ),
    status: (adapter) => callJson((out) => adStatus(adapter, out) as never, "status"),
    version: () => callJson((out) => adVersion(out) as never, "version"),
    getClipboard: (adapter) => callJson((out) => adGetClipboard(adapter, out) as never, "get_clipboard"),
    setClipboard: (adapter, text) => {
      const resultCode = Number(adSetClipboard(adapter, text));
      if (resultCode !== 0) {
        throw lastError(resultCode);
      }
      return { ok: true };
    },
    freeString: (pointer) => adFreeString(pointer),
    lastError,
  };
}

function getBridge(): NativeBridge {
  if (bridgeState === null) {
    try {
      bridgeState = { bridge: loadBridge(), error: null };
    } catch (error) {
      bridgeState = {
        bridge: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  if (!bridgeState.bridge) {
    throw new Error(bridgeState.error ?? "agent-desktop FFI library unavailable");
  }
  return bridgeState.bridge;
}

export function agentDesktopNativeAvailability(): {
  available: boolean;
  libraryPath: string | null;
  reason: string | null;
} {
  const libraryPath = resolveAgentDesktopFfiLibraryPath();
  try {
    const bridge = getBridge();
    return { available: true, libraryPath: bridge.libraryPath, reason: null };
  } catch (error) {
    return {
      available: false,
      libraryPath,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * One adapter per process. `ad_execute_by_ref` serializes desktop mutations
 * internally; the promise chain here keeps koffi calls off overlapping stacks
 * (the ABI is thread-safe but not reentrant per adapter handle).
 */
let adapterPromise: Promise<unknown> | null = null;
let operationChain: Promise<unknown> = Promise.resolve();

function getAdapter(bridge: NativeBridge): Promise<unknown> {
  adapterPromise ??= Promise.resolve(bridge.createAdapter());
  return adapterPromise;
}

function serialize<T>(operation: () => Promise<T> | T): Promise<T> {
  const next = operationChain.then(operation, operation);
  operationChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function withAdapter<T>(operation: (bridge: NativeBridge, adapter: unknown) => T): Promise<T> {
  return await serialize(() => {
    const bridge = getBridge();
    return getAdapter(bridge).then((adapter) => operation(bridge, adapter));
  });
}

export interface AgentDesktopSnapshotNode {
  ref_id?: string;
  role?: string;
  name?: string;
  value?: string;
  description?: string;
  available_actions?: string[];
  states?: string[];
  children?: AgentDesktopSnapshotNode[];
  [key: string]: unknown;
}

export interface AgentDesktopSnapshotResult {
  snapshotId: string | null;
  app: string | null;
  window: Record<string, unknown> | null;
  refCount: number;
  complete: boolean;
  tree: AgentDesktopSnapshotNode | null;
  envelope: Record<string, unknown>;
}

export async function agentDesktopNativeSnapshot(
  options: {
    app?: string | null;
    surface?: AgentDesktopSnapshotSurface;
    maxDepth?: number;
    interactiveOnly?: boolean;
    compact?: boolean;
  } = {},
): Promise<AgentDesktopSnapshotResult> {
  const surface = options.surface ?? "focused";
  return await withAdapter((bridge, adapter) => {
    const envelope = bridge.snapshot(adapter, {
      app: options.app ?? null,
      surface,
      maxDepth: options.maxDepth ?? 8,
      interactiveOnly: options.interactiveOnly ?? true,
      compact: options.compact ?? false,
    });
    const data = (envelope.data ?? {}) as Record<string, unknown>;
    return {
      snapshotId: typeof data.snapshot_id === "string" ? data.snapshot_id : null,
      app: typeof data.app === "string" ? data.app : (options.app ?? null),
      window: (data.window as Record<string, unknown> | undefined) ?? null,
      refCount: typeof data.ref_count === "number" ? data.ref_count : 0,
      complete: data.complete !== false,
      tree: (data.tree as AgentDesktopSnapshotNode | undefined) ?? null,
      envelope,
    };
  });
}

export interface AgentDesktopActionResult {
  ok: boolean;
  action: string | null;
  refId: string | null;
  disposition: { delivery: string | null; retry: string | null } | null;
  steps: Array<Record<string, unknown>>;
  envelope: Record<string, unknown>;
}

export async function agentDesktopNativeAct(params: {
  refId: string;
  action: AgentDesktopAction;
  policy?: AgentDesktopInteractionPolicy;
  timeoutMs?: number;
}): Promise<AgentDesktopActionResult> {
  if (!params.refId.trim()) {
    throw new AgentDesktopNativeError({
      code: "INVALID_ARGS",
      resultCode: -10,
      message: "refId is required",
    });
  }
  return await withAdapter((bridge, adapter) => {
    const envelope = bridge.executeByRef(
      adapter,
      params.refId,
      params.action,
      params.policy ?? "headless",
      params.timeoutMs ?? -1,
    );
    const data = (envelope.data ?? {}) as Record<string, unknown>;
    const disposition = (data.disposition ?? null) as
      | { delivery?: string; retry?: string }
      | null;
    return {
      ok: envelope.ok === true,
      action: typeof data.action === "string" ? data.action : null,
      refId: typeof data.ref_id === "string" ? data.ref_id : params.refId,
      disposition: disposition
        ? {
            delivery: typeof disposition.delivery === "string" ? disposition.delivery : null,
            retry: typeof disposition.retry === "string" ? disposition.retry : null,
          }
        : null,
      steps: Array.isArray(data.steps) ? (data.steps as Array<Record<string, unknown>>) : [],
      envelope,
    };
  });
}

export async function agentDesktopNativeStatus(): Promise<Record<string, unknown>> {
  return await withAdapter((bridge, adapter) => bridge.status(adapter));
}

export async function agentDesktopNativeVersion(): Promise<Record<string, unknown>> {
  const bridge = getBridge();
  return bridge.version();
}

export async function agentDesktopNativeReadClipboard(): Promise<string | null> {
  const result = await withAdapter((bridge, adapter) => bridge.getClipboard(adapter));
  const data = (result.data ?? {}) as Record<string, unknown>;
  return typeof data.text === "string" ? data.text : null;
}

export async function agentDesktopNativeWriteClipboard(text: string): Promise<void> {
  await withAdapter((bridge, adapter) => bridge.setClipboard(adapter, text));
}

/**
 * Model discovery for OpenAI-compatible providers.
 *
 * Settings asks the provider for its catalogue instead of making the user type
 * model ids by hand: `GET {base}/models` is the one endpoint every
 * OpenAI-compatible server implements (OpenAI, Ollama, vLLM, LM Studio,
 * OpenRouter, DeepSeek, …). The parsing lives here so it is unit-testable
 * without Electron.
 */

export interface ProviderModelListResult {
  models: string[];
}

/**
 * Resolve the catalogue URL for an OpenAI-compatible base URL.
 *
 * Providers differ on whether the configured host already carries the version
 * segment (`https://api.openai.com/v1` vs `https://api.openai.com`), so append
 * `/v1` only when it is missing. Ollama-style hosts without a version segment
 * are served by the same OpenAI-compatible route.
 */
export function openAiCompatibleModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "";
  }
  return /\/v\d+[a-z]*$/i.test(trimmed) ? `${trimmed}/models` : `${trimmed}/v1/models`;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function modelIdsFromEntries(entries: unknown[]): string[] {
  const ids = new Set<string>();
  for (const entry of entries) {
    const id =
      typeof entry === "string"
        ? entry
        : typeof entry === "object" && entry !== null
          ? ((entry as { id?: unknown; name?: unknown }).id ??
            (entry as { name?: unknown }).name)
          : undefined;
    if (typeof id !== "string") {
      continue;
    }
    const trimmed = id.trim();
    if (trimmed) {
      ids.add(trimmed);
    }
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

/**
 * Collect model ids from the shapes providers actually return:
 * `{ data: [{ id }] }` (OpenAI and friends), `{ models: [{ name }] }` (Ollama),
 * or a bare array.
 */
export function modelIdsFromProviderPayload(payload: unknown): string[] {
  if (Array.isArray(payload)) {
    return modelIdsFromEntries(payload);
  }
  if (typeof payload !== "object" || payload === null) {
    return [];
  }
  const record = payload as { data?: unknown; models?: unknown };
  if (Array.isArray(record.data)) {
    return modelIdsFromEntries(record.data);
  }
  if (Array.isArray(record.models)) {
    return modelIdsFromEntries(record.models);
  }
  return [];
}
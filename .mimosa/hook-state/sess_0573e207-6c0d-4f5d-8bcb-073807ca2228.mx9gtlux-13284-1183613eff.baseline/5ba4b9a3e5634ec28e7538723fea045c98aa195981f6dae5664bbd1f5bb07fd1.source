/**
 * Which provider ids the model catalogue refuses to project.
 *
 * The retired ids belong to managed cloud providers this fork no longer ships.
 * They are still meaningful as *user-configured* providers though: Settings
 * pre-fills `openai_direct` for a local, OpenAI-compatible endpoint, so a saved
 * document legitimately carries that id with a base_url. Dropping such an entry
 * is what makes a saved provider and its models disappear from every model
 * picker, leaving the app permanently on "configure a provider".
 *
 * Keeping the rule here (with the list) makes it unit-testable without
 * Electron.
 */

export const RETIRED_RUNTIME_PROVIDER_IDS: ReadonlySet<string> = new Set([
  "openai_codex",
  "openai_direct",
  "anthropic_direct",
  "gemini_direct",
  "ollama_direct",
  "ollama_local",
  "openrouter_direct",
  "minimax",
  "minimax_direct",
]);

/**
 * The comparison key for a provider id. Callers building a set of
 * user-configured ids must key it with this, or the lookup silently misses.
 */
export function normalizeRuntimeProviderIdKey(providerId: string): string {
  return providerId.trim().toLowerCase();
}

/**
 * True when a provider id must be left out of the catalogue.
 *
 * `userConfiguredProviderIds` holds the ids the runtime config document
 * declares with an explicit base URL, keyed by
 * {@link normalizeRuntimeProviderIdKey}; those win over the retirement list.
 */
export function isRetiredRuntimeProviderId(
  providerId: string,
  userConfiguredProviderIds?: ReadonlySet<string>,
): boolean {
  const normalized = normalizeRuntimeProviderIdKey(providerId);
  if (!RETIRED_RUNTIME_PROVIDER_IDS.has(normalized)) {
    return false;
  }
  return !(userConfiguredProviderIds?.has(normalized) ?? false);
}
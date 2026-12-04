/**
 * Harnesses still maturing — surfaced with a "Beta" tag in the agents list
 * and the harness picker. Currently none: pi is the only shipped harness and
 * it is considered stable.
 */
const BETA_HARNESS_IDS = new Set<string>([]);

export function isBetaHarness(id: string | null | undefined): boolean {
  return typeof id === "string" && BETA_HARNESS_IDS.has(id.toLowerCase());
}

/**
 * A short, actionable sign-in hint for a harness. pi is built in and needs no
 * sign-in, so this only ever fires for a harness added later.
 */
export function harnessLoginHint(
  id: string | null | undefined,
  displayName?: string | null,
): string {
  const name = displayName || (typeof id === "string" ? id : "") || "this agent";
  return `Authenticate the ${name} CLI (and configure a model), then re-detect.`;
}

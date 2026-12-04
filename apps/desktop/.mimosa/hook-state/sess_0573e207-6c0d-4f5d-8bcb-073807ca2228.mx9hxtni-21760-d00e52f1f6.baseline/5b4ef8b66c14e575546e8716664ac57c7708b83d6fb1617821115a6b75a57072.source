/**
 * Capabilities that depend on the hosted MiraHub service.
 *
 * This fork runs with no cloud, and the hub host (hub.miraos.ai) does not
 * resolve. Anything that would publish to or browse MiraHub is therefore off by
 * default — otherwise the UI offers an action whose only outcome is a dead end
 * (or, worse, a failed web surface).
 *
 * The LOCAL stores MiraHub used to front (MiraApps, skills, combos, MCP servers)
 * are unaffected: they live in Customize and keep working with no cloud.
 *
 * Flip to true only when a real hub backend is configured (set
 * MIRAOS_HUB_APP_BASE_URL and a reachable API).
 */
export const HUB_FEATURES_ENABLED = false;
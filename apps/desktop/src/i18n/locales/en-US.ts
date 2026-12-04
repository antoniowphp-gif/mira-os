/**
 * English catalog — the source of truth for every translatable string.
 *
 * Keys are grouped by surface (`settings.*`, `sidebar.*`, `chat.*`, …) so a
 * translator can work one area at a time and a diff stays readable. When adding
 * a key here, add it to every other locale too — `types.ts` types the others
 * against this object, so a gap fails typecheck instead of shipping English
 * text inside a Portuguese UI.
 *
 * Placeholders use `{name}` and are substituted by `t(key, params)`.
 */
export const enUS = {
  // ── Common ────────────────────────────────────────────────────────────
  "common.cancel": "Cancel",
  "common.save": "Save",
  "common.close": "Close",
  "common.delete": "Delete",
  "common.rename": "Rename",
  "common.retry": "Try again",
  "common.loading": "Loading…",
  "common.unavailable": "Unavailable",
  "common.enabled": "Enabled",
  "common.disabled": "Disabled",

  // ── Settings: navigation + shell ──────────────────────────────────────
  "settings.title": "Settings",
  "settings.nav.general": "General",
  "settings.nav.account": "Account",
  "settings.nav.agents": "Agents",
  "settings.nav.providers": "Model Providers",
  "settings.nav.channels": "Channels",
  "settings.nav.memory": "Memory",
  "settings.nav.submissions": "Submissions",

  // ── Settings → General: Appearance ───────────────────────────────────
  "settings.appearance.title": "Appearance",
  "settings.appearance.language": "Language",
  "settings.appearance.languageDescription":
    "The language used across the app.",
  "settings.appearance.languageSystem": "System default",
  "settings.appearance.languageSystemDescription":
    "Follows your operating system language when it is supported; otherwise English.",
  "settings.appearance.colorScheme": "Color scheme",
  "settings.appearance.colorSchemeDescription": "System, light, or dark.",
  "settings.appearance.font": "Font",
  "settings.appearance.fontDescription": "The typeface used across the app.",

  // ── Settings → General: Notifications ────────────────────────────────
  "settings.notifications.title": "Notifications",
  "settings.notifications.desktop": "Desktop notifications",
  "settings.notifications.desktopDescription":
    "Get system alerts when reminders fire and tasks complete. Click an alert to jump to the workspace.",

  // ── Settings → General: Power ────────────────────────────────────────
  "settings.power.title": "Power",
  "settings.power.keepAwake": "Keep computer awake",
  "settings.power.keepAwakeDescription":
    "Automations and channels only run while your computer is awake.",

  // ── Settings → General: App ──────────────────────────────────────────
  "settings.app.title": "App",
  "settings.app.name": "MiraOS Desktop",
  "settings.app.version": "Version",
  "settings.app.updates": "Desktop updates",
  "settings.app.updatesUnavailable":
    "In-app desktop updates are unavailable on this build.",
  "settings.app.betaUpdates": "Beta updates",
  "settings.app.betaUpdatesLatest": "Latest",
  "settings.app.betaUpdatesUnavailable":
    "In-app update channels are unavailable on this build.",

  // ── Settings → General: Keyboard shortcuts ───────────────────────────
  "settings.shortcuts.title": "Keyboard shortcuts",
  "settings.shortcuts.pressPrefix": "Press",
  "settings.shortcuts.pressSuffix": "anywhere in the app to pop this list up.",
  "settings.shortcuts.navigation": "Navigation",
  "settings.shortcuts.search": "Search",
  "settings.shortcuts.newTab": "New tab",
  "settings.shortcuts.toggleSidebar": "Toggle sidebar",
  "settings.shortcuts.closeTab": "Close current tab",
  "settings.shortcuts.closeWindow": "Close window",
  "settings.shortcuts.chat": "Chat",
  "settings.shortcuts.newChat": "New chat",
  "settings.shortcuts.toggleChatMode": "Toggle chat mode",
  "settings.shortcuts.toggleChatPanel": "Toggle chat panel",
  "settings.shortcuts.help": "Help",
  "settings.shortcuts.shortcutList": "Keyboard shortcuts",

  // ── Settings → General: Diagnostics ──────────────────────────────────
  "settings.diagnostics.title": "Diagnostics",
  "settings.diagnostics.bundle": "Diagnostics bundle",
  "settings.diagnostics.bundleDescription":
    "Logs, a snapshot of the runtime databases, and a redacted config. Stays on your device.",
  "settings.diagnostics.workspaceConfig": "Workspace config",
  "settings.diagnostics.workspaceConfigDescription":
    "The raw workspace.yaml the runtime compiles into the agent's MCP servers, skills, and tools — handy for confirming an installed MiraApp wrote its mcp_registry entry.",

  // ── Sidebar ──────────────────────────────────────────────────────────
  "sidebar.newChat": "New chat",
  "sidebar.projects": "Projects",
  "sidebar.automations": "Automations",
  "sidebar.channels": "Channels",
  "sidebar.browsers": "Browsers",
  "sidebar.customize": "Customize",
  "sidebar.pluginsSkills": "Plugins/Skills",
  "sidebar.remoteSsh": "Remote SSH",
  "sidebar.general": "General",
  "sidebar.scheduled": "Scheduled",
  "sidebar.settings": "Settings",
  "sidebar.business": "Business",
  "sidebar.search": "Search",

  // ── Chat ─────────────────────────────────────────────────────────────
  "chat.working": "Working",
  "chat.loadingWorkspace": "Loading workspace context…",
  "chat.selectWorkspace": "Select a workspace to start chatting.",
  "chat.noModels": "No models available. Configure a provider to start chatting.",
  "chat.placeholder": "Ask anything, or describe what you want done",
  "chat.newChat": "New chat",
  "chat.share": "Share",
} as const;

/** The key union every locale must satisfy. */
export type MessageKey = keyof typeof enUS;
export type Catalog = Record<MessageKey, string>;

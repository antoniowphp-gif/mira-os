import {
  AlertTriangle,
  Bot,
  BrainCircuit,
  Check,
  CircleHelp,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  Info,
  KeyRound,
  Loader2,
  Send,
  RefreshCw,
  RotateCcw,
  Settings2,
  User2,
} from "@/components/ui/icons";
import { useAtom } from "jotai";
import { useCallback, useEffect, useState } from "react";

import { AuthPanel } from "@/components/auth/AuthPanel";
import {
} from "@/components/layout/shell/state/ui";
import { ChannelsPane } from "@/components/panes/ChannelsPane";
import { MemoryPane } from "@/components/panes/MemoryPane";
import { MediaGenerationSettings } from "@/components/settings/MediaGenerationSettings";
import {
  AgentsSettingsPanel,
  LocalProviderSettingsPanel,
  SettingsCard,
  SettingsMenuSelectRow,
  SettingsPage,
  SettingsRow,
  SettingsScreen,
  type SettingsScreenNavEntry,
  SettingsSection,
  SettingsToggle,
  SubmissionsPanel,
} from "@/components/settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ViewTransition } from "@/components/ui/view-transition";
import { useWorkspaceDesktop } from "@/lib/workspaceDesktop";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n";
import {
  KEYBOARD_SHORTCUT_GROUPS,
  modifierKeyLabel,
  shortcutKeyLabel,
} from "@/components/layout/shell/keyboardShortcuts";
import { cn } from "@/lib/utils";

import type {
  ColorScheme,
  FontFamily,
} from "@/components/layout/themes";

const FONT_FAMILY_LABELS: Record<FontFamily, string> = {
  inter: "Inter",
  system: "System",
  jakarta: "Plus Jakarta Sans",
  plex: "IBM Plex Sans",
};

const COLOR_SCHEME_LABELS: Record<ColorScheme, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

/**
 * Section order mirrors the reference — General first (the most common
 * destination) then identity, billing, integrations, then read-only
 * inspect surfaces (submissions, about) at the bottom. The section ids
 * stay the legacy `UiSettingsPaneSection` strings so the IPC
 * `onOpenSettingsPane(section)` channel keeps working unchanged.
 */
const SETTINGS_NAV: ReadonlyArray<
  SettingsScreenNavEntry<UiSettingsPaneSection> & { labelKey: MessageKey }
> = [
  { id: "settings", label: "General", labelKey: "settings.nav.general", icon: Settings2 },
  { id: "account", label: "Account", labelKey: "settings.nav.account", icon: User2 },
  { id: "agents", label: "Agents", labelKey: "settings.nav.agents", icon: Bot },
  { id: "byok", label: "Model Providers", labelKey: "settings.nav.providers", icon: KeyRound },
  { id: "channels", label: "Channels", labelKey: "settings.nav.channels", icon: Send },
  { id: "memory", label: "Memory", labelKey: "settings.nav.memory", icon: BrainCircuit },
];

const ABOUT_LINKS = [
  {
    id: "home",
    label: "Homepage",
    icon: Globe,
    href: "https://www.miraos.ai",
  },
  {
    id: "docs",
    label: "Docs",
    icon: Info,
    href: "https://github.com/miraos-ai/MiraOS",
  },
  {
    id: "help",
    label: "Get help",
    icon: CircleHelp,
    href: "https://github.com/miraos-ai/MiraOS/issues",
  },
] as const;

/**
 * Page heading for a section. Takes `t` rather than calling `useI18n` because it
 * is a plain function called during render, not a component.
 */
function pageTitle(
  section: UiSettingsPaneSection,
  t: (key: MessageKey) => string,
): string {
  switch (section) {
    case "account":
      return t("settings.nav.account");
    case "agents":
      return t("settings.nav.agents");
    // "byok" had no case, so the Model Providers pane rendered under the
    // fallback heading "General". "integrations" had one and no render branch —
    // a title over an empty pane — and is gone with the rest of the dead
    // sections.
    case "byok":
      return t("settings.nav.providers");
    case "channels":
      return t("settings.nav.channels");
    case "memory":
      return t("settings.nav.memory");
    case "submissions":
      return t("settings.nav.submissions");
    default:
      return t("settings.nav.general");
  }
}

function pageDescription(_section: UiSettingsPaneSection): string | undefined {
  return undefined;
}

function formatBundleBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const rounded =
    value >= 10 || unitIndex === 0
      ? Math.round(value)
      : Math.round(value * 10) / 10;
  return `${rounded} ${units[unitIndex]}`;
}

interface AppUpdateVisualState {
  badge: string;
  message: string;
  progressPercent: number | null;
  error: boolean;
  readyToInstall: boolean;
}

function aboutAppUpdateState(
  status: AppUpdateStatusPayload | null,
): AppUpdateVisualState {
  if (!status) {
    return {
      badge: "Loading",
      message: "Loading desktop update status.",
      progressPercent: null,
      error: false,
      readyToInstall: false,
    };
  }

  const latestVersion = status.latestVersion?.trim()
    ? `v${status.latestVersion.trim()}`
    : "the latest release";
  const channelLabel = status.channel === "beta" ? "beta" : "stable";

  if (!status.supported) {
    return {
      badge: "Unavailable",
      message: "In-app desktop updates are unavailable on this build.",
      progressPercent: null,
      error: false,
      readyToInstall: false,
    };
  }

  if (status.error) {
    return {
      badge: "Error",
      message: status.error,
      progressPercent: null,
      error: true,
      readyToInstall: false,
    };
  }

  if (status.downloaded) {
    return {
      badge: "Ready",
      message: `${latestVersion} has finished downloading and is ready to install.`,
      progressPercent: null,
      error: false,
      readyToInstall: true,
    };
  }

  if (status.available) {
    const progressPercent =
      typeof status.downloadProgressPercent === "number"
        ? Math.max(0, Math.min(100, Math.round(status.downloadProgressPercent)))
        : 0;
    return {
      badge: "Downloading",
      message: `Downloading ${latestVersion} in the background.`,
      progressPercent,
      error: false,
      readyToInstall: false,
    };
  }

  if (status.checking) {
    return {
      badge: "Checking",
      message: `Checking for the latest ${channelLabel} desktop release.`,
      progressPercent: null,
      error: false,
      readyToInstall: false,
    };
  }

  return {
    badge: "Current",
    message: `This device is up to date on the ${channelLabel} channel.`,
    progressPercent: null,
    error: false,
    readyToInstall: false,
  };
}

export interface SettingsScreenRootProps {
  activeSection: UiSettingsPaneSection;
  appVersion: string;
  onSectionChange: (section: UiSettingsPaneSection) => void;
  colorScheme: ColorScheme;
  onColorSchemeChange: (scheme: ColorScheme) => void;
  fontFamily: FontFamily;
  fontFamilies: readonly FontFamily[];
  onFontFamilyChange: (font: FontFamily) => void;
  desktopNotificationsEnabled: boolean;
  onDesktopNotificationsChange: (enabled: boolean) => void;
  keepAwakeEnabled: boolean;
  onKeepAwakeChange: (enabled: boolean) => void;
  onOpenExternalUrl: (url: string) => void;
  /** When set, opens Submissions panel pre-expanded on this submission. */
  submissionsFocusId?: string | null;
}

export function SettingsScreenRoot({
  activeSection,
  appVersion,
  onSectionChange,
  colorScheme,
  onColorSchemeChange,
  fontFamily,
  fontFamilies,
  onFontFamilyChange,
  desktopNotificationsEnabled,
  onDesktopNotificationsChange,
  keepAwakeEnabled,
  onKeepAwakeChange,
  onOpenExternalUrl,
  submissionsFocusId = null,
}: SettingsScreenRootProps) {
  const { t, locale, preference, setPreference, localeLabels, supportedLocales } =
    useI18n();
  const displayAppVersion = appVersion.trim() || t("common.unavailable");
  const [diagnosticsExportState, setDiagnosticsExportState] = useState<{
    status: "idle" | "exporting" | "success" | "error";
    message: string;
    bundlePath: string;
    sizeBytes: number;
  }>({
    status: "idle",
    message: "",
    bundlePath: "",
    sizeBytes: 0,
  });
  const [diagnosticsPathCopied, setDiagnosticsPathCopied] = useState(false);
  const [appUpdateStatus, setAppUpdateStatus] =
    useState<AppUpdateStatusPayload | null>(null);
  const [appUpdateChannelPending, setAppUpdateChannelPending] = useState(false);
  const [appUpdateInstallPending, setAppUpdateInstallPending] = useState(false);
  const [appUpdateCheckPending, setAppUpdateCheckPending] = useState(false);

  // Observe in-app update status while the settings screen is mounted.
  // The Electron main process owns checks/downloads so this route can unmount
  // without changing updater behavior.
  useEffect(() => {
    let cancelled = false;
    void window.electronAPI.appUpdate.getStatus().then((status) => {
      if (!cancelled) {
        setAppUpdateStatus(status);
      }
    });
    const unsubscribe = window.electronAPI.appUpdate.onStateChange((status) => {
      if (!cancelled) {
        setAppUpdateStatus(status);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!appUpdateStatus?.downloaded) {
      setAppUpdateInstallPending(false);
    }
  }, [appUpdateStatus?.downloaded]);

  async function handleExportDiagnosticsBundle() {
    if (diagnosticsExportState.status === "exporting") {
      return;
    }
    setDiagnosticsPathCopied(false);
    setDiagnosticsExportState((prev) => ({
      ...prev,
      status: "exporting",
      message: "",
    }));
    try {
      const result = await window.electronAPI.diagnostics.exportBundle();
      setDiagnosticsExportState({
        status: "success",
        message: "",
        bundlePath: result.bundlePath,
        sizeBytes: result.archiveSizeBytes,
      });
    } catch (error) {
      setDiagnosticsExportState((prev) => ({
        ...prev,
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to export diagnostics bundle.",
      }));
    }
  }

  async function handleRevealDiagnosticsBundle() {
    if (!diagnosticsExportState.bundlePath) {
      return;
    }
    await window.electronAPI.diagnostics.revealBundle(
      diagnosticsExportState.bundlePath,
    );
  }

  async function handleCopyDiagnosticsPath() {
    if (!diagnosticsExportState.bundlePath) {
      return;
    }
    try {
      await navigator.clipboard.writeText(diagnosticsExportState.bundlePath);
      setDiagnosticsPathCopied(true);
      window.setTimeout(() => setDiagnosticsPathCopied(false), 1500);
    } catch {
      setDiagnosticsPathCopied(false);
    }
  }

  async function handleSetBetaChannel(checked: boolean) {
    setAppUpdateChannelPending(true);
    try {
      const status = await window.electronAPI.appUpdate.setChannel(
        checked ? "beta" : "latest",
      );
      setAppUpdateStatus(status);
    } finally {
      setAppUpdateChannelPending(false);
    }
  }

  function handleInstallAppUpdateNow() {
    if (appUpdateInstallPending) {
      return;
    }

    setAppUpdateInstallPending(true);
    void window.electronAPI.appUpdate.installNow().catch((error) => {
      console.error("Failed to install the downloaded desktop update.", error);
      setAppUpdateInstallPending(false);
    });
  }

  async function handleCheckForUpdatesNow() {
    if (appUpdateCheckPending) {
      return;
    }
    setAppUpdateCheckPending(true);
    try {
      const status = await window.electronAPI.appUpdate.checkNow();
      setAppUpdateStatus(status);
    } catch (error) {
      console.error("Failed to check for desktop updates.", error);
    } finally {
      setAppUpdateCheckPending(false);
    }
  }

  const betaChannelEnabled = appUpdateStatus?.channel === "beta";
  const appUpdateChannelUnavailable = appUpdateStatus
    ? !appUpdateStatus.supported
    : true;
  const appUpdateState = aboutAppUpdateState(appUpdateStatus);

  return (
    <SettingsScreen
      // Translate in the nav rail without teaching it about i18n: map the
      // stored label to its catalog entry here.
      sections={SETTINGS_NAV.map((entry) => ({
        ...entry,
        label: t(entry.labelKey),
      }))}
      activeSection={activeSection}
      onSectionChange={onSectionChange}
      railFooter={
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          {ABOUT_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Tooltip key={link.id}>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => onOpenExternalUrl(link.href)}
                      aria-label={link.label}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <Icon className="size-3.5" />
                    </Button>
                  }
                />
                <TooltipContent>{link.label}</TooltipContent>
              </Tooltip>
            );
          })}
          <span className="ml-auto font-mono tabular-nums">
            v{displayAppVersion}
          </span>
        </div>
      }
    >
      <SettingsPage
        title={pageTitle(activeSection, t)}
        description={pageDescription(activeSection)}
      >
        <ViewTransition
          className="grid gap-6"
          transitionKey={activeSection}
          variant="slide"
        >
        {activeSection === "account" ? <AuthPanel /> : null}

        {activeSection === "agents" ? (
          <div className="grid gap-6">
            <AgentsSettingsPanel />
            <MediaGenerationSettings />
          </div>
        ) : null}

        {activeSection === "byok" ? <LocalProviderSettingsPanel /> : null}

        {activeSection === "channels" ? <ChannelsPane embedded /> : null}

        {activeSection === "memory" ? <MemoryPane embedded /> : null}

        {activeSection === "submissions" ? (
          <SubmissionsPanel initialFocusedId={submissionsFocusId} />
        ) : null}

        {activeSection === "settings" ? (
          <>
            <SettingsSection title={t("settings.appearance.title")}>
              <SettingsCard>
                {/* Language first: it changes the rest of this screen, so it
                    should be the first thing a user looking for it sees. */}
                <SettingsMenuSelectRow
                  label={t("settings.appearance.language")}
                  description={t("settings.appearance.languageDescription")}
                  value={preference}
                  onValueChange={(value) =>
                    setPreference(value as typeof preference)
                  }
                  options={[
                    {
                      value: "system",
                      label: t("settings.appearance.languageSystem"),
                    },
                    ...supportedLocales.map((locale) => ({
                      value: locale,
                      label: localeLabels[locale],
                    })),
                  ]}
                />
                <SettingsMenuSelectRow
                  label={t("settings.appearance.colorScheme")}
                  description={t("settings.appearance.colorSchemeDescription")}
                  value={colorScheme}
                  onValueChange={(value) =>
                    onColorSchemeChange(value as ColorScheme)
                  }
                  options={(["system", "light", "dark"] as const).map((scheme) => ({
                    value: scheme,
                    label: COLOR_SCHEME_LABELS[scheme],
                  }))}
                />
                <SettingsMenuSelectRow
                  label={t("settings.appearance.font")}
                  description={t("settings.appearance.fontDescription")}
                  value={fontFamily}
                  onValueChange={(value) =>
                    onFontFamilyChange(value as FontFamily)
                  }
                  options={fontFamilies.map((font) => ({
                    value: font,
                    label: FONT_FAMILY_LABELS[font],
                  }))}
                />
              </SettingsCard>
            </SettingsSection>

            <SettingsSection title={t("settings.notifications.title")}>
              <SettingsCard>
                <SettingsToggle
                  label={t("settings.notifications.desktop")}
                  description={t("settings.notifications.desktopDescription")}
                  checked={desktopNotificationsEnabled}
                  onCheckedChange={onDesktopNotificationsChange}
                />
              </SettingsCard>
            </SettingsSection>

            <SettingsSection title={t("settings.power.title")}>
              <SettingsCard>
                <SettingsToggle
                  label={t("settings.power.keepAwake")}
                  description={t("settings.power.keepAwakeDescription")}
                  checked={keepAwakeEnabled}
                  onCheckedChange={onKeepAwakeChange}
                />
              </SettingsCard>
            </SettingsSection>

            <SettingsSection title={t("settings.app.title")}>
              <SettingsCard>
                <SettingsRow
                  label={t("settings.app.name")}
                  description={t("settings.app.version")}
                >
                  <Badge
                    variant="outline"
                    className="border-border bg-fg-2 font-mono text-[11px] text-foreground"
                  >
                    v{displayAppVersion}
                  </Badge>
                </SettingsRow>

                {/* Desktop updates row stays a custom layout — it carries
                    a progress bar + dynamic install button that doesn't fit
                    the simple SettingsRow shape. Padding/spacing match the
                    surrounding rows. */}
                <div aria-live="polite" className="px-4 py-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <span>Desktop updates</span>
                        <Badge
                          variant="outline"
                          className={`border-border bg-fg-2 text-[11px] ${
                            appUpdateState.error
                              ? "text-destructive"
                              : "text-muted-foreground"
                          }`}
                        >
                          {appUpdateState.badge}
                        </Badge>
                      </div>
                      <div
                        className={`mt-0.5 text-xs leading-5 ${
                          appUpdateState.error
                            ? "text-destructive"
                            : "text-muted-foreground"
                        }`}
                      >
                        {appUpdateState.message}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {appUpdateState.progressPercent !== null ? (
                        <div className="text-xs font-medium tabular-nums text-foreground">
                          {appUpdateState.progressPercent}%
                        </div>
                      ) : null}
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Check for updates"
                              onClick={() => void handleCheckForUpdatesNow()}
                              disabled={
                                !appUpdateStatus?.supported ||
                                appUpdateCheckPending ||
                                Boolean(appUpdateStatus?.checking) ||
                                appUpdateState.progressPercent !== null ||
                                appUpdateState.readyToInstall
                              }
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <RefreshCw
                                className={cn(
                                  "size-3.5",
                                  (appUpdateCheckPending ||
                                    appUpdateStatus?.checking) &&
                                    "animate-spin",
                                )}
                              />
                            </Button>
                          }
                        />
                        <TooltipContent>Check for updates</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>

                  {appUpdateState.progressPercent !== null ? (
                    <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-fg-8">
                      <div
                        className={`h-full rounded-full transition-[width] ${
                          appUpdateState.error
                            ? "bg-destructive"
                            : "bg-primary"
                        }`}
                        style={{
                          width: `${appUpdateState.progressPercent}%`,
                        }}
                      />
                    </div>
                  ) : null}

                  {appUpdateState.readyToInstall ? (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleInstallAppUpdateNow}
                        disabled={appUpdateInstallPending}
                      >
                        {appUpdateInstallPending ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <RotateCcw className="size-4" />
                        )}
                        {appUpdateInstallPending
                          ? "Restarting..."
                          : "Update and Restart Now"}
                      </Button>
                    </div>
                  ) : null}
                </div>

                <SettingsToggle
                  label={
                    <span className="flex items-center gap-2">
                      {t("settings.app.betaUpdates")}
                      <Badge
                        variant="outline"
                        className="border-border bg-fg-2 text-[11px] text-muted-foreground"
                      >
                        {betaChannelEnabled
                          ? "Beta"
                          : t("settings.app.betaUpdatesLatest")}
                      </Badge>
                    </span>
                  }
                  description={
                    appUpdateChannelUnavailable
                      ? t("settings.app.betaUpdatesUnavailable")
                      : "Opt into beta desktop releases before they reach the stable channel."
                  }
                  checked={betaChannelEnabled}
                  onCheckedChange={(checked) => {
                    void handleSetBetaChannel(checked);
                  }}
                  disabled={appUpdateChannelPending || appUpdateChannelUnavailable}
                />
              </SettingsCard>
            </SettingsSection>

            <SettingsSection
              title={t("settings.shortcuts.title")}
              description={
                <span className="flex items-center gap-1.5">
                  <span>{t("settings.shortcuts.pressPrefix")}</span>
                  <Kbd>{modifierKeyLabel()}</Kbd>
                  <Kbd>/</Kbd>
                  <span>{t("settings.shortcuts.pressSuffix")}</span>
                </span>
              }
            >
              <SettingsCard>
                {KEYBOARD_SHORTCUT_GROUPS.map((group, groupIdx) => (
                  <div key={group.headingKey}>
                    <div
                      className={cn(
                        "flex items-center px-4 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-foreground/40",
                        groupIdx === 0 ? "pt-3" : "pt-4",
                      )}
                    >
                      {t(group.headingKey)}
                    </div>
                    <div className="flex flex-col">
                      {group.items.map((item) => (
                        <div
                          key={item.labelKey}
                          className="flex items-center gap-3 px-4 py-2"
                        >
                          <span className="min-w-0 flex-1 truncate text-sm text-foreground/85">
                            {t(item.labelKey)}
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {item.keys.map((k, i) => (
                              <Kbd key={`${item.labelKey}:${i}:${k}`}>
                                {shortcutKeyLabel(k)}
                              </Kbd>
                            ))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </SettingsCard>
            </SettingsSection>

            <SettingsSection title={t("settings.diagnostics.title")}>
              <SettingsCard>
                <SettingsRow
                  label={t("settings.diagnostics.bundle")}
                  description={t("settings.diagnostics.bundleDescription")}
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={diagnosticsExportState.status === "exporting"}
                    onClick={() => void handleExportDiagnosticsBundle()}
                  >
                    {diagnosticsExportState.status === "exporting" ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Exporting…
                      </>
                    ) : diagnosticsExportState.status === "success" ? (
                      "Re-export"
                    ) : (
                      "Export"
                    )}
                  </Button>
                </SettingsRow>
                {diagnosticsExportState.status === "success" &&
                diagnosticsExportState.bundlePath ? (
                  <div className="flex items-center gap-2 px-4 py-2.5 text-xs">
                    <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-500" />
                    <span className="truncate font-mono text-muted-foreground">
                      {diagnosticsExportState.bundlePath}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      · {formatBundleBytes(diagnosticsExportState.sizeBytes)}
                    </span>
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => void handleRevealDiagnosticsBundle()}
                      >
                        <FolderOpen className="size-3" />
                        Reveal
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => void handleCopyDiagnosticsPath()}
                      >
                        {diagnosticsPathCopied ? (
                          <>
                            <Check className="size-3" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="size-3" />
                            Copy
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {diagnosticsExportState.status === "error" &&
                diagnosticsExportState.message ? (
                  <div className="flex items-start gap-2 px-4 py-2.5 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span className="wrap-break-word">
                      {diagnosticsExportState.message}
                    </span>
                  </div>
                ) : null}
              </SettingsCard>
            </SettingsSection>

            <SettingsSection
              title={t("settings.diagnostics.workspaceConfig")}
              description={t(
                "settings.diagnostics.workspaceConfigDescription",
              )}
            >
              <WorkspaceConfigDiagnosticsCard />
            </SettingsSection>
          </>
        ) : null}
        </ViewTransition>
      </SettingsPage>
    </SettingsScreen>
  );
}

/**
 * Read-only viewer for the active workspace's workspace.yaml. Pulls the
 * file verbatim from the runtime so Settings → Diagnostics can show the
 * ground truth the runner compiles from — e.g. whether a MiraApp's
 * mcp_registry entry is actually present.
 */
function WorkspaceConfigDiagnosticsCard() {
  const { selectedWorkspace } = useWorkspaceDesktop();
  const workspaceId = selectedWorkspace?.id?.trim() || "";
  const [state, setState] = useState<{
    status: "idle" | "loading" | "loaded" | "error";
    path: string;
    content: string;
    exists: boolean;
    message: string;
  }>({ status: "idle", path: "", content: "", exists: false, message: "" });
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!workspaceId) {
      setState({
        status: "error",
        path: "",
        content: "",
        exists: false,
        message: "No active workspace.",
      });
      return;
    }
    setState((prev) => ({ ...prev, status: "loading", message: "" }));
    try {
      const result =
        await window.electronAPI.workspace.getConfigYaml(workspaceId);
      setState({
        status: "loaded",
        path: result.path,
        content: result.content,
        exists: result.exists,
        message: "",
      });
    } catch (error) {
      setState((prev) => ({
        ...prev,
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to read workspace.yaml.",
      }));
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCopy() {
    if (!state.content) {
      return;
    }
    try {
      await navigator.clipboard.writeText(state.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <SettingsCard>
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground">
            workspace.yaml
          </div>
          {state.path ? (
            <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
              {state.path}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={state.status === "loading"}
            onClick={() => void load()}
          >
            {state.status === "loading" ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <RotateCcw className="size-3" />
            )}
            Refresh
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!state.content}
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <>
                <Check className="size-3" />
                Copied
              </>
            ) : (
              <>
                <Copy className="size-3" />
                Copy
              </>
            )}
          </Button>
        </div>
      </div>
      {state.status === "error" ? (
        <div className="flex items-start gap-2 px-4 pb-3 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="wrap-break-word">{state.message}</span>
        </div>
      ) : state.status === "loaded" && !state.exists ? (
        <div className="px-4 pb-3 text-xs text-muted-foreground">
          No workspace.yaml on disk yet.
        </div>
      ) : state.content ? (
        <pre className="max-h-96 overflow-auto whitespace-pre border-t border-border bg-fg-2 px-4 py-3 font-mono text-[11px] leading-5 text-foreground">
          {state.content}
        </pre>
      ) : state.status === "loading" ? (
        <div className="px-4 pb-3 text-xs text-muted-foreground">Loading…</div>
      ) : null}
    </SettingsCard>
  );
}


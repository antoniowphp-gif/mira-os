import { isWindowsDesktop } from "@/lib/windowControls";
import type { MessageKey } from "@/i18n/locales/en-US";

/**
 * Source of truth for the keyboard-shortcut cheatsheet. Consumed by:
 *   - the `?` cheatsheet overlay (Overlays.tsx → KeyboardShortcutsOverlay)
 *   - the inline list in Settings → General → Keyboard shortcuts
 *
 * Grouped by intent so users can scan instead of read a flat list. Keys are
 * stored as the canonical macOS glyphs (⌘, ⇧, …) and mapped to the platform's
 * labels at render time via `shortcutKeyLabel` — on Windows the same bindings
 * fire on Ctrl/Shift/Alt (the handlers already test `metaKey || ctrlKey`), so
 * the display must say "Ctrl" there instead of "⌘".
 */

/** macOS glyph → Windows word. Keys not listed render unchanged. */
const WINDOWS_KEY_LABELS: Record<string, string> = {
  "⌘": "Ctrl",
  "⌃": "Ctrl",
  "⇧": "Shift",
  "⌥": "Alt",
  "⏎": "Enter",
  "↵": "Enter",
  "⌫": "Backspace",
  "⎋": "Esc",
};

/** Render a single canonical shortcut glyph for the current platform. */
export function shortcutKeyLabel(key: string): string {
  return isWindowsDesktop() ? (WINDOWS_KEY_LABELS[key] ?? key) : key;
}

/** The primary modifier for the current platform: "⌘" on macOS, "Ctrl" on Windows. */
export function modifierKeyLabel(): string {
  return shortcutKeyLabel("⌘");
}
export interface KeyboardShortcutItem {
  /** i18n key for the label; resolved at render time. */
  readonly labelKey: MessageKey;
  readonly keys: ReadonlyArray<string>;
}

export interface KeyboardShortcutGroup {
  /** i18n key for the group heading; resolved at render time. */
  readonly headingKey: MessageKey;
  readonly items: ReadonlyArray<KeyboardShortcutItem>;
}

/**
 * The cheatsheet data carries i18n KEYS, not strings — this module is plain data
 * with no React context, so translating here would need a provider at module
 * scope. Consumers resolve the keys with `t()`.
 */
export const KEYBOARD_SHORTCUT_GROUPS: ReadonlyArray<KeyboardShortcutGroup> = [
  {
    headingKey: "settings.shortcuts.navigation",
    items: [
      { labelKey: "settings.shortcuts.search", keys: ["⌘", "K"] },
      { labelKey: "settings.shortcuts.newTab", keys: ["⌘", "T"] },
      { labelKey: "settings.shortcuts.toggleSidebar", keys: ["⌘", "\\"] },
      { labelKey: "settings.shortcuts.closeTab", keys: ["⌘", "W"] },
      { labelKey: "settings.shortcuts.closeWindow", keys: ["⌘", "⇧", "W"] },
    ],
  },
  {
    headingKey: "settings.shortcuts.chat",
    items: [
      { labelKey: "settings.shortcuts.newChat", keys: ["⌘", "N"] },
      { labelKey: "settings.shortcuts.toggleChatMode", keys: ["⌘", "."] },
      { labelKey: "settings.shortcuts.toggleChatPanel", keys: ["⌘", "⇧", "."] },
    ],
  },
  {
    headingKey: "settings.shortcuts.help",
    items: [
      { labelKey: "settings.shortcuts.shortcutList", keys: ["⌘", "/"] },
    ],
  },
];

export const SHORTCUT_ACCELERATORS = {
  search: ["⌘", "K"],
  newTab: ["⌘", "T"],
} as const satisfies Record<string, ReadonlyArray<string>>;

export const acceleratorGlyph = (keys: ReadonlyArray<string>): string =>
  keys
    .map(shortcutKeyLabel)
    // "⌘K" reads fine glyph-adjacent; "CtrlK" doesn't, so join with "+" once
    // any key rendered as a word (Windows).
    .join(isWindowsDesktop() ? "+" : "");

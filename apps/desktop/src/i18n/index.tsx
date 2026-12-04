import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { enUS, type Catalog, type MessageKey } from "./locales/en-US";
import { ptBR } from "./locales/pt-BR";
import {
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  type Locale,
  type MessageParams,
} from "./types";

export type { MessageKey, Catalog, Locale, MessageParams };
export { SUPPORTED_LOCALES, DEFAULT_LOCALE, LOCALE_LABELS };

const CATALOGS: Record<Locale, Catalog> = {
  "en-US": enUS,
  "pt-BR": ptBR,
};

/** `null` means "follow the system", which is the default: a user whose OS is
 *  Portuguese should not have to find a setting to read the app. */
const STORAGE_KEY = "miraos-locale-v1";

export type LocalePreference = Locale | "system";

interface I18nContextValue {
  /** The language strings are actually rendered in. */
  locale: Locale;
  /** What the user chose — `"system"` unless they picked a language. */
  preference: LocalePreference;
  setPreference: (next: LocalePreference) => void;
  t: (key: MessageKey, params?: MessageParams) => string;
  localeLabels: Record<Locale, string>;
  supportedLocales: readonly Locale[];
}

const I18nContext = createContext<I18nContextValue | null>(null);

/**
 * Map an OS language tag onto a supported locale.
 *
 * Deliberately loose on region: `pt`, `pt-BR`, `pt-PT` and `pt-BR-x-foo` all
 * resolve to `pt-BR`, because shipping a second Portuguese variant is not worth
 * falling back to English over. Anything unknown resolves to the default.
 */
export function resolveLocaleFromLanguageTag(
  languageTag: string | null | undefined,
): Locale {
  const normalized = (languageTag ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) {
    return DEFAULT_LOCALE;
  }
  // Exact match first, so a region-specific entry can win once it exists.
  const exact = SUPPORTED_LOCALES.find(
    (candidate) => candidate.toLowerCase() === normalized,
  );
  if (exact) {
    return exact;
  }
  const base = normalized.split("-")[0] ?? "";
  const byBase = SUPPORTED_LOCALES.find(
    (candidate) => candidate.toLowerCase().split("-")[0] === base,
  );
  return byBase ?? DEFAULT_LOCALE;
}

function detectSystemLocale(): Locale {
  if (typeof navigator === "undefined") {
    return DEFAULT_LOCALE;
  }
  // `languages` is ordered by user preference and is the better signal; the
  // first entry is the primary UI language.
  const candidates = Array.isArray(navigator.languages)
    ? navigator.languages
    : [];
  for (const candidate of candidates) {
    const resolved = resolveLocaleFromLanguageTag(candidate);
    // Only accept a candidate that actually matched — otherwise every unknown
    // language would resolve to the default and mask a later pt-BR entry.
    if (
      SUPPORTED_LOCALES.some(
        (locale) => locale.toLowerCase().split("-")[0] ===
          candidate.toLowerCase().split("-")[0],
      )
    ) {
      return resolved;
    }
  }
  return resolveLocaleFromLanguageTag(navigator.language);
}

function readStoredPreference(): LocalePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return "system";
    }
    const value = raw.trim();
    if (value === "system") {
      return "system";
    }
    return SUPPORTED_LOCALES.includes(value as Locale)
      ? (value as Locale)
      : "system";
  } catch {
    // Storage can be unavailable (private mode, disabled). Following the system
    // is a sane default and never throws again.
    return "system";
  }
}

/**
 * Substitute `{name}` placeholders. Missing params are left verbatim so a gap is
 * visible in the UI rather than silently dropping the value.
 */
export function formatMessage(
  template: string,
  params?: MessageParams,
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] =
    useState<LocalePreference>(readStoredPreference);
  // Detected once per mount; re-reading `navigator` on every render would be
  // pointless and would fight the user's explicit choice.
  const [systemLocale] = useState<Locale>(detectSystemLocale);

  const locale: Locale =
    preference === "system" ? systemLocale : preference;

  const setPreference = useCallback((next: LocalePreference) => {
    setPreferenceState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Persistence is a convenience; the in-memory choice still applies.
    }
  }, []);

  // Keep the document language honest for assistive tech, spellcheck and any
  // CSS that keys off `:lang()`.
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const t = useCallback(
    (key: MessageKey, params?: MessageParams): string => {
      const catalog = CATALOGS[locale] ?? CATALOGS[DEFAULT_LOCALE];
      // Fall back to English for a key the active catalog is somehow missing, so
      // a partial translation degrades to readable text, never to the raw key.
      const template = catalog[key] ?? enUS[key] ?? key;
      return formatMessage(template, params);
    },
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      preference,
      setPreference,
      t,
      localeLabels: LOCALE_LABELS,
      supportedLocales: SUPPORTED_LOCALES,
    }),
    [locale, preference, setPreference, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Access the active catalog.
 *
 * Throws outside a provider on purpose: a silent English fallback would hide a
 * missing provider and ship an untranslated screen.
 */
export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used inside an I18nProvider.");
  }
  return context;
}

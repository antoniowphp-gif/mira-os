/**
 * i18n type surface.
 *
 * `en-US` is the SOURCE OF TRUTH: its catalog object defines the key set, and
 * every other locale is typed against it. A missing translation is therefore a
 * compile error rather than a silent English fallback discovered in production.
 * Adding a language means adding one file to `locales/` and registering it —
 * no other code changes.
 */

export const SUPPORTED_LOCALES = ["en-US", "pt-BR"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en-US";

/** Human labels for the language picker, each written in its OWN language —
 *  a Portuguese speaker looking for Portuguese should not have to read
 *  "Portuguese" in a language they cannot read. */
export const LOCALE_LABELS: Record<Locale, string> = {
  "en-US": "English",
  "pt-BR": "Português (Brasil)",
};

/** Values substituted into `{placeholders}`. */
export type MessageParams = Record<string, string | number>;

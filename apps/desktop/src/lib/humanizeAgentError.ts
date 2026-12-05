import type { MessageKey } from "@/i18n";

export interface HumanAgentError {
  /** Plain-language, user-facing line. Never raw internal jargon. */
  headline: string;
  /** The original text, surfaced only behind a "Show details" disclosure.
   *  Empty when the raw message already reads like a human sentence. */
  details: string;
}

const PATTERNS: { test: RegExp; headlineKey: MessageKey }[] = [
  {
    test: /stale worker|abandoned by a stale|claimed input was abandoned|terminal event|runner emitted/i,
    headlineKey: "chat.errorInterrupted",
  },
  {
    test: /timed out|timeout|deadline exceeded/i,
    headlineKey: "chat.errorTimedOut",
  },
  {
    test: /econnrefused|enotfound|fetch failed|network|socket|disconnect|connection (refused|reset|closed)/i,
    headlineKey: "chat.errorRuntimeDisconnected",
  },
  {
    test: /out of memory|\boom\b|\bkilled\b|exit code (137|139)/i,
    headlineKey: "chat.errorOutOfResources",
  },
  {
    test: /rate limit|\b429\b|quota|too many requests/i,
    headlineKey: "chat.errorRateLimited",
  },
  {
    test: /\bcancell?ed\b|\baborted\b/i,
    headlineKey: "chat.errorCancelled",
  },
];

const JARGON =
  /\b(worker|runner|runtime|stack|traceback|exception|payload|socket|emit(ted)?|sandbox|process|errno|exit code|null|undefined|nonetype|stderr|stdout)\b/i;
const CODEISH = /[{}[\]<>]|::|0x[0-9a-f]{4,}|\bat .+:\d+\)?/;

function looksTechnical(text: string): boolean {
  return JARGON.test(text) || CODEISH.test(text);
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Map a raw agent/runtime failure string to a calm, user-facing message.
 *  Keeps the original around (in `details`) for power users to expand —
 *  the caller decides whether to surface it. */
export function humanizeAgentError(
  raw: string | null | undefined,
  translate: (key: MessageKey) => string,
): HumanAgentError {
  const text = (raw ?? "").trim();
  if (!text) {
    return { headline: translate("chat.errorGeneric"), details: "" };
  }

  for (const { test, headlineKey } of PATTERNS) {
    if (test.test(text)) {
      return { headline: translate(headlineKey), details: text };
    }
  }

  // Drop a short "Context: " prefix that the failure formatter may prepend.
  const body = text.replace(/^[^:\n]{1,40}:\s+/, "").trim() || text;

  if (looksTechnical(body)) {
    return { headline: translate("chat.errorGeneric"), details: text };
  }

  // Already reads like a human sentence — show it directly, no disclosure.
  return { headline: capitalize(body), details: "" };
}

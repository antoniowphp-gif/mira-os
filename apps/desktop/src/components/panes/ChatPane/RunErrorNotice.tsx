import { useState } from "react";
import { ChevronRight, CircleAlert, X } from "@/components/ui/icons";
import { useI18n } from "@/i18n";
import { humanizeAgentError } from "@/lib/humanizeAgentError";

/** Keep run failures visible until the user dismisses them or starts another run. */
export function RunErrorNotice({
  text,
  onDismiss,
}: {
  text: string;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const { headline, details } = humanizeAgentError(text, t);
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/[0.04] px-3 py-2.5"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-relaxed text-foreground">{headline}</p>
        {details ? (
          <>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
              className="mt-1.5 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ChevronRight className={`size-3 ${expanded ? "rotate-90" : ""}`} />
              {expanded ? t("chat.hideDetails") : t("chat.showDetails")}
            </button>
            {expanded ? (
              <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap rounded-lg bg-fg-4 px-2.5 py-2 font-mono text-xs text-muted-foreground">
                {details}
              </pre>
            ) : null}
          </>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={t("chat.dismiss")}
        onClick={onDismiss}
        className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

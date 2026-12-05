import { useEffect, useState } from "react";
import { Loader2, Paperclip, PencilLine, Square } from "@/components/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusDot } from "@/components/ui/status-dot";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const ISSUE_STATUS_OPTIONS: Array<{
  value: IssueStatusPayload;
  disabled?: boolean;
}> = [
  { value: "todo" },
  { value: "in_progress", disabled: true },
  { value: "in_review" },
  { value: "blocked" },
  { value: "done" },
];

const ISSUE_PRIORITY_OPTIONS: IssuePriorityPayload[] = [
  "critical",
  "high",
  "medium",
  "low",
];

function issueStatusVariant(
  status: IssueStatusPayload,
): "success" | "warning" | "info" | "primary" | "muted" {
  switch (status) {
    case "done":
      return "success";
    case "blocked":
      return "warning";
    case "in_progress":
      return "primary";
    case "in_review":
      return "info";
    case "backlog":
      return "muted";
    case "todo":
    default:
      return "info";
  }
}

interface IssueThreadControlsProps {
  issue: IssueRecordPayload;
  isPending: boolean;
  errorMessage: string;
  onChangeStatus: (status: IssueStatusPayload) => Promise<void>;
  onChangePriority: (priority: IssuePriorityPayload | null) => Promise<void>;
  onSaveDetails: (fields: {
    title: string;
    description: string | null;
    blockerReason: string | null;
  }) => Promise<boolean>;
  onStopIssueRun: () => Promise<void>;
}

export function issueStatusLabel(
  status: IssueStatusPayload,
  translate: ReturnType<typeof useI18n>["t"],
): string {
  switch (status) {
    case "todo":
      return translate("chat.issueStatusTodo");
    case "in_progress":
      return translate("chat.issueStatusInProgress");
    case "in_review":
      return translate("chat.issueStatusInReview");
    case "blocked":
      return translate("chat.issueStatusWaiting");
    case "done":
      return translate("chat.issueStatusDone");
    case "backlog":
      return translate("chat.issueStatusBacklog");
  }
}

export function IssueThreadControls({
  issue,
  isPending,
  errorMessage,
  onChangeStatus,
  onChangePriority,
  onSaveDetails,
  onStopIssueRun,
}: IssueThreadControlsProps) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState(issue.title);
  const [draftDescription, setDraftDescription] = useState(
    issue.description ?? "",
  );
  const [draftBlockerReason, setDraftBlockerReason] = useState(
    issue.blocker_reason ?? "",
  );
  const [localErrorMessage, setLocalErrorMessage] = useState("");

  useEffect(() => {
    setDraftTitle(issue.title);
    setDraftDescription(issue.description ?? "");
    setDraftBlockerReason(issue.blocker_reason ?? "");
    setLocalErrorMessage("");
    setDetailsOpen(false);
  }, [issue.blocker_reason, issue.description, issue.issue_id, issue.title]);

  const isRunning = Boolean(issue.active_subagent_id);
  const attachmentsLabel =
    issue.attachments.length === 1
      ? t("chat.oneIssueAttachment")
      : t("chat.manyIssueAttachments", { count: issue.attachments.length });
  const priorityLabel = (priority: IssuePriorityPayload) => {
    switch (priority) {
      case "critical":
        return t("chat.issuePriorityCritical");
      case "high":
        return t("chat.issuePriorityHigh");
      case "medium":
        return t("chat.issuePriorityMedium");
      case "low":
        return t("chat.issuePriorityLow");
    }
  };
  const statusOptions =
    issue.status === "backlog"
      ? [
          {
            value: "backlog" as IssueStatusPayload,
            label: t("chat.issueStatusBacklogHidden"),
            disabled: true,
          },
          ...ISSUE_STATUS_OPTIONS,
        ]
      : ISSUE_STATUS_OPTIONS;

  const handleSaveDetails = async () => {
    const normalizedTitle = draftTitle.trim();
    if (!normalizedTitle) {
      setLocalErrorMessage(t("chat.issueTitleRequired"));
      return;
    }
    const normalizedBlockerReason = draftBlockerReason.trim();
    if (issue.status === "blocked" && !normalizedBlockerReason) {
      setLocalErrorMessage(t("chat.waitingIssuesNeedBlockerReason"));
      return;
    }
    setLocalErrorMessage("");
    const saved = await onSaveDetails({
      title: normalizedTitle,
      description: draftDescription.trim() || null,
      blockerReason:
        issue.status === "blocked" ? normalizedBlockerReason : null,
    });
    if (saved) {
      setDetailsOpen(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card/85 px-4 py-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="rounded-full">
              {issue.issue_id}
            </Badge>
            <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.05] px-2 py-1 text-[11px] text-foreground/60">
              <StatusDot
                variant={issueStatusVariant(issue.status)}
                pulse={issue.status === "in_progress"}
              />
              {issueStatusLabel(issue.status, t)}
            </span>
            {issue.priority ? (
              <span className="rounded-full bg-foreground/[0.05] px-2 py-1 text-[11px] text-foreground/60">
                {priorityLabel(issue.priority)}
              </span>
            ) : null}
            {issue.attachments.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.05] px-2 py-1 text-[11px] text-foreground/60">
                <Paperclip className="size-3" />
                {attachmentsLabel}
              </span>
            ) : null}
          </div>

          <div className="mt-3 min-w-0">
            <div className="truncate text-sm font-medium text-foreground">
              {issue.title || t("chat.untitledIssue")}
            </div>
            {issue.description ? (
              <div className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-foreground/58">
                {issue.description}
              </div>
            ) : null}
          </div>

          {issue.blocker_reason ? (
            <div className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-100/85">
              {issue.blocker_reason}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isRunning ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onStopIssueRun()}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Square className="size-4" />
              )}
              {t("chat.stopIssueRunAction")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setLocalErrorMessage("");
              setDetailsOpen((current) => !current);
            }}
            disabled={isPending || isRunning}
          >
            <PencilLine className="size-4" />
            {t("chat.editIssueDetails")}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Select
          value={issue.status}
          onValueChange={(value) => {
            if (!value) return;
            void onChangeStatus(value as IssueStatusPayload);
          }}
          disabled={isPending || isRunning}
        >
          <SelectTrigger className="h-8 w-full bg-card text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            {statusOptions.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                disabled={option.disabled}
              >
                {"label" in option
                  ? option.label
                  : issueStatusLabel(option.value, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={issue.priority ?? "__none__"}
          onValueChange={(value) => {
            if (!value) return;
            void onChangePriority(
              value === "__none__" ? null : (value as IssuePriorityPayload),
            );
          }}
          disabled={isPending || isRunning}
        >
          <SelectTrigger className="h-8 w-full bg-card text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItem value="__none__">
              {t("chat.issuePriorityNone")}
            </SelectItem>
            {ISSUE_PRIORITY_OPTIONS.map((priority) => (
              <SelectItem key={priority} value={priority}>
                {priorityLabel(priority)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isRunning ? (
        <div className="mt-3 text-xs text-foreground/48">
          {t("chat.issueFieldsLocked")}
        </div>
      ) : null}

      {detailsOpen ? (
        <div className="mt-4 grid gap-3 border-t border-border/70 pt-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-foreground/45">
              {t("chat.issueTitleLabel")}
            </div>
            <Input
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              placeholder={t("chat.issueTitlePlaceholder")}
              className="h-9 bg-background"
            />
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-foreground/45">
              {t("chat.issueDescriptionLabel")}
            </div>
            <Textarea
              value={draftDescription}
              onChange={(event) => setDraftDescription(event.target.value)}
              placeholder={t("chat.issueDescriptionPlaceholder")}
              className="min-h-[120px] resize-y bg-background"
            />
          </div>
          {issue.status === "blocked" ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wide text-foreground/45">
                {t("chat.issueBlockerReasonLabel")}
              </div>
              <Textarea
                value={draftBlockerReason}
                onChange={(event) => setDraftBlockerReason(event.target.value)}
                placeholder={t("chat.issueBlockedReasonPlaceholder")}
                className="min-h-[84px] resize-y bg-background"
              />
            </div>
          ) : null}
          {issue.attachments.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wide text-foreground/45">
                {t("chat.issueAttachmentsLabel")}
              </div>
              <div className="flex flex-wrap gap-2">
                {issue.attachments.map((attachment) => (
                  <span
                    key={attachment.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-foreground/[0.05] px-2.5 py-1 text-[11px] text-foreground/62"
                  >
                    <Paperclip className="size-3" />
                    <span className="truncate">{attachment.name}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <div
              className={cn(
                "min-h-[20px] text-xs",
                localErrorMessage || errorMessage
                  ? "text-destructive"
                  : "text-foreground/45",
              )}
            >
              {localErrorMessage || errorMessage || " "}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraftTitle(issue.title);
                  setDraftDescription(issue.description ?? "");
                  setDraftBlockerReason(issue.blocker_reason ?? "");
                  setLocalErrorMessage("");
                  setDetailsOpen(false);
                }}
                disabled={isPending}
              >
                {t("chat.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSaveDetails()}
                disabled={isPending}
              >
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                {t("chat.save")}
              </Button>
            </div>
          </div>
        </div>
      ) : errorMessage ? (
        <div className="mt-3 text-xs text-destructive">{errorMessage}</div>
      ) : null}
    </div>
  );
}

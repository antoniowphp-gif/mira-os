import type {
  ChatAssistantSegment,
  ChatExecutionTimelineItem,
  ChatMessage,
  ChatTraceStep,
} from "./types";

export function appendAssistantOutputSegment(
  segments: ChatAssistantSegment[],
  text: string,
  tone: ChatMessage["tone"] = "default",
): ChatAssistantSegment[] {
  if (!text) return segments;
  // Deltas are buffered until a message or execution boundary. A new flush
  // represents a separate fragment even if no tool ran between messages.
  return [...segments, { kind: "output", text, tone }];
}

export function isVisibleExecutionItem(item: ChatExecutionTimelineItem): boolean {
  return item.kind === "thinking"
    ? Boolean(item.text.trim())
    : item.step.status !== "error";
}

export function isVisibleAssistantSegment(segment: ChatAssistantSegment): boolean {
  return segment.kind === "output"
    ? segment.tone !== "error" && Boolean(segment.text.trim())
    : segment.items.some(isVisibleExecutionItem);
}

/**
 * A tool or phase can run more than once in a turn. Keep updates attached to
 * their own occurrence so a later start cannot rewrite an earlier message.
 */
export function resolveTraceStepOccurrence(
  segments: ChatAssistantSegment[],
  pending: ChatExecutionTimelineItem[],
  incoming: ChatTraceStep,
): ChatTraceStep {
  const baseId = incoming.id;
  const matches = (item: ChatExecutionTimelineItem) => {
    if (item.kind !== "trace_step") return false;
    const id = item.step.id;
    return id === baseId ||
      (id.startsWith(`${baseId}#`) && /^\d+$/.test(id.slice(baseId.length + 1)));
  };
  const candidates = [
    ...segments.flatMap((segment) => segment.kind === "execution" ? segment.items : []),
    ...pending,
  ];
  const previous = candidates
    .filter((item): item is Extract<ChatExecutionTimelineItem, { kind: "trace_step" }> =>
      matches(item) && item.order <= incoming.order)
    .sort((left, right) => right.order - left.order)[0];
  if (!previous) return incoming;
  if (
    incoming.status === "running" &&
    previous.step.status !== "running" &&
    incoming.order > previous.order
  ) {
    return { ...incoming, id: `${baseId}#${incoming.order}` };
  }
  return { ...incoming, id: previous.step.id };
}

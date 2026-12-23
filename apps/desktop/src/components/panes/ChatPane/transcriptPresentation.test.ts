import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatAssistantSegment, ChatTraceStep } from "./types";
import {
  appendAssistantOutputSegment,
  isVisibleAssistantSegment,
  resolveTraceStepOccurrence,
} from "./transcriptPresentation";

const step = (order: number, status: ChatTraceStep["status"]): ChatTraceStep => ({
  id: "tool:read",
  kind: "tool",
  title: "Read",
  status,
  details: [],
  order,
});

const execution = (value: ChatTraceStep): ChatAssistantSegment => ({
  kind: "execution",
  items: [{ id: `trace:${value.id}`, kind: "trace_step", step: value, order: value.order }],
});

test("separate message boundaries preserve adjacent output in order", () => {
  let segments: ChatAssistantSegment[] = [];
  segments = appendAssistantOutputSegment(segments, "Primeiro");
  segments = appendAssistantOutputSegment(segments, "Segundo");
  assert.deepEqual(segments.map((segment) => segment.kind === "output" && segment.text), [
    "Primeiro", "Segundo",
  ]);
});

test("repeated tools update their own occurrence after intervening output", () => {
  const first = step(1, "completed");
  const segments = appendAssistantOutputSegment([execution(first)], "Continuando");
  const second = resolveTraceStepOccurrence(segments, [], step(4, "running"));
  assert.equal(second.id, "tool:read#4");
  const completed = resolveTraceStepOccurrence(
    segments,
    [{ id: "trace:tool:read#4", kind: "trace_step", step: second, order: 4 }],
    step(5, "completed"),
  );
  assert.equal(completed.id, second.id);
  assert.equal(resolveTraceStepOccurrence(segments, [], step(2, "completed")).id, first.id);
});

test("failed output and failed steps are not restored as chat messages", () => {
  assert.equal(isVisibleAssistantSegment({ kind: "output", text: "Run failed", tone: "error" }), false);
  assert.equal(isVisibleAssistantSegment(execution(step(1, "error"))), false);
  assert.equal(isVisibleAssistantSegment({ kind: "output", text: "Resposta" }), true);
  assert.equal(isVisibleAssistantSegment(execution(step(2, "completed"))), true);
});

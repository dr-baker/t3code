import { MessageId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import type { GroupedThreadFeedRow } from "./pending-thread-feed";
import {
  resolveThreadFeedFinalResponse,
  resolveThreadFeedSubmissionAnchor,
  resolveThreadWorkGroupInitialScroll,
} from "./thread-feed-scroll-position";

describe("tool-group scroll restoration", () => {
  const position = {
    rowId: "read-output",
    offsetWithinRow: 80,
    scrollOffset: 600,
  };

  it("restores the visible row and its detail offset rather than stale absolute pixels", () => {
    const before = [{ id: "first" }, { id: "read-output" }, { id: "last" }];
    const after = [{ id: "older" }, ...before];
    expect(resolveThreadWorkGroupInitialScroll(before, position)).toEqual({
      index: 1,
      viewOffset: -80,
    });
    expect(resolveThreadWorkGroupInitialScroll(after, position)).toEqual({
      index: 2,
      viewOffset: -80,
    });
  });
});

describe("resolveThreadFeedSubmissionAnchor", () => {
  it("keeps an offline first message at the end", () => {
    expect(
      resolveThreadFeedSubmissionAnchor({
        currentAnchorMessageId: null,
        submittedMessageId: "offline-first",
        hasStartedTurn: false,
        hasUserMessage: false,
        queuedMessageCount: 0,
        deliveryDeferred: true,
      }),
    ).toBeNull();
  });

  it("anchors the first user message in a thread", () => {
    expect(
      resolveThreadFeedSubmissionAnchor({
        currentAnchorMessageId: null,
        submittedMessageId: "first-message",
        hasStartedTurn: false,
        hasUserMessage: false,
        deliveryDeferred: false,
        queuedMessageCount: 0,
      }),
    ).toBe("first-message");
  });

  it("preserves the first-message anchor when another message is queued", () => {
    expect(
      resolveThreadFeedSubmissionAnchor({
        currentAnchorMessageId: "first-message",
        submittedMessageId: "second-message",
        hasStartedTurn: false,
        hasUserMessage: false,
        deliveryDeferred: false,
        queuedMessageCount: 1,
      }),
    ).toBe("first-message");
  });

  it("keeps the first message's anchor, not the follow-up's, after a user message appears", () => {
    const followUp = {
      submittedMessageId: "second-message",
      hasStartedTurn: true,
      hasUserMessage: true,
      deliveryDeferred: false,
      queuedMessageCount: 0,
    };
    expect(
      resolveThreadFeedSubmissionAnchor({ ...followUp, currentAnchorMessageId: "first-message" }),
    ).toBe("first-message");
    expect(
      resolveThreadFeedSubmissionAnchor({ ...followUp, currentAnchorMessageId: null }),
    ).toBeNull();
  });

  // regression: #7897 stop pushing follow-up messages to the top
  it("does not anchor a thread that has already started a turn", () => {
    expect(
      resolveThreadFeedSubmissionAnchor({
        currentAnchorMessageId: null,
        submittedMessageId: "second-message",
        hasStartedTurn: true,
        hasUserMessage: false,
        deliveryDeferred: false,
        queuedMessageCount: 0,
      }),
    ).toBeNull();
  });
});

function messageRow(input: {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly runId?: RunId | null;
  readonly streaming?: boolean;
}): GroupedThreadFeedRow {
  return {
    type: "message",
    id: input.id,
    createdAt: "2026-11-30T00:00:00.000Z",
    userMessageGrouping: {
      groupedWithPrevious: false,
      groupedWithNext: false,
      continuesSteer: false,
    },
    message: {
      id: MessageId.make(input.id),
      role: input.role,
      text: input.text,
      attachments: [],
      visibility: "local",
      sourceThreadId: ThreadId.make("thread-1"),
      runId: input.runId ?? null,
      createdAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-11-30T00:00:00.000Z",
      streaming: input.streaming ?? false,
    },
  };
}

describe("resolveThreadFeedFinalResponse", () => {
  it("targets the latest turn's completed final response and stops at a newer user message", () => {
    const run1 = RunId.make("run-1");
    const run2 = RunId.make("run-2");
    const firstTurn: ReadonlyArray<GroupedThreadFeedRow> = [
      messageRow({ id: "u1", role: "user", text: "Question 1", runId: run1 }),
      messageRow({ id: "a1", role: "assistant", text: "Answer 1", runId: run1 }),
    ];

    expect(
      resolveThreadFeedFinalResponse({
        rows: firstTurn,
        runlessWorkActive: false,
        latestRunId: run1,
        unsettledTurnId: null,
        terminalAssistantMessageIds: new Set(["a1"]),
      }),
    ).toMatchObject({ id: "a1" });

    expect(
      resolveThreadFeedFinalResponse({
        rows: [
          ...firstTurn,
          messageRow({ id: "u2", role: "user", text: "Question 2", runId: run2 }),
        ],
        runlessWorkActive: false,
        latestRunId: run2,
        unsettledTurnId: run2,
        terminalAssistantMessageIds: new Set(["a1"]),
      }),
    ).toBeUndefined();

    expect(
      resolveThreadFeedFinalResponse({
        rows: firstTurn,
        runlessWorkActive: false,
        latestRunId: run2,
        unsettledTurnId: run2,
        terminalAssistantMessageIds: new Set(["a1"]),
      }),
    ).toBeUndefined();
  });
  it("ignores a selected rewrite after a newer userless run finishes", () => {
    const source = RunId.make("source");
    const newer = RunId.make("continuation");
    const selected = {
      threadId: ThreadId.make("child"),
      runId: RunId.make("rewrite"),
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "test" },
    };
    const rows = [
      {
        type: "rewrite",
        id: "rewrite:source",
        createdAt: "2026-11-30T00:00:00.000Z",
        runId: source,
        selected,
        group: { candidates: [selected], selectedThreadId: selected.threadId },
        userMessageGrouping: {
          groupedWithPrevious: false,
          groupedWithNext: false,
          continuesSteer: false,
        },
      },
    ] satisfies GroupedThreadFeedRow[];
    const input = {
      rows,
      unsettledTurnId: null,
      runlessWorkActive: false,
      terminalAssistantMessageIds: new Set<string>(),
    };
    expect(resolveThreadFeedFinalResponse({ ...input, latestRunId: source })).toBe(rows[0]);
    expect(resolveThreadFeedFinalResponse({ ...input, latestRunId: newer })).toBeUndefined();
  });
});

import type { RunId } from "@t3tools/contracts";
import type { GroupedThreadFeedRow } from "./pending-thread-feed";

export interface ThreadWorkGroupScrollPosition {
  readonly rowId: string;
  readonly offsetWithinRow: number;
  readonly scrollOffset: number;
}

export function resolveThreadFeedFinalResponse(input: {
  readonly rows: ReadonlyArray<GroupedThreadFeedRow>;
  readonly runlessWorkActive: boolean;
  readonly latestRunId: RunId | null;
  readonly unsettledTurnId: RunId | null;
  readonly terminalAssistantMessageIds: ReadonlySet<string>;
}) {
  for (let index = input.rows.length - 1; index >= 0; index -= 1) {
    const entry = input.rows[index];
    if (!entry) continue;

    if (
      entry.type === "guest-pending" ||
      entry.type === "pending-fold" ||
      (entry.type === "message" && entry.message.role === "user") ||
      (entry.type === "run-fold" && entry.workingSince !== undefined)
    ) {
      return undefined;
    }

    const runId =
      entry.type === "message" ? entry.message.runId : "runId" in entry ? entry.runId : null;
    if (runId !== null && input.latestRunId !== null && runId !== input.latestRunId)
      return undefined;
    if (entry.type === "rewrite" && entry.selected !== undefined) {
      return entry;
    }

    if (entry.type === "activity-group" && entry.activities.length === 1) {
      const item = entry.activities[0]?.projectedItem.item;
      if (item?.type === "proposed_plan" && item.status === "completed") {
        return entry;
      }
    }

    if (entry.type !== "message" || entry.message.role !== "assistant") {
      continue;
    }

    const { message } = entry;
    if (input.unsettledTurnId !== null && message.runId !== input.unsettledTurnId) {
      return undefined;
    }
    if (!message.text.trim() && !message.attachments?.length) {
      continue;
    }

    const item = message.projectedItem?.item;
    const phase = item?.type === "assistant_message" ? item.phase : undefined;
    if (
      phase === "final_answer" ||
      (phase === undefined &&
        !message.streaming &&
        (item === undefined || item.status === "completed") &&
        (message.runId === null
          ? !input.runlessWorkActive
          : message.runId !== input.unsettledTurnId &&
            input.terminalAssistantMessageIds.has(message.id)))
    ) {
      return entry;
    }
  }

  return undefined;
}

export function resolveThreadWorkGroupInitialScroll(
  rows: ReadonlyArray<{ readonly id: string }>,
  position: ThreadWorkGroupScrollPosition | undefined,
) {
  const index = position ? rows.findIndex((row) => row.id === position.rowId) : -1;
  return index >= 0 && position ? { index, viewOffset: -position.offsetWithinRow } : undefined;
}

export function resolveThreadFeedSubmissionAnchor<AnchorId>(input: {
  readonly currentAnchorMessageId: AnchorId | null;
  readonly submittedMessageId: AnchorId;
  readonly hasStartedTurn: boolean;
  readonly hasUserMessage: boolean;
  readonly queuedMessageCount: number;
  readonly deliveryDeferred: boolean;
}): AnchorId | null {
  // Keeping the first message's anchor holds a short thread in place; a follow-up never anchors.
  if (input.currentAnchorMessageId !== null) {
    return input.currentAnchorMessageId;
  }

  if (input.deliveryDeferred || input.hasStartedTurn || input.hasUserMessage) {
    return null;
  }

  return input.queuedMessageCount > 0 ? null : input.submittedMessageId;
}

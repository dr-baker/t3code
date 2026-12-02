import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";

import {
  latestUnheldRun,
  latestRootProviderFailure,
} from "@t3tools/shared/orchestrationV2ThreadError";

import type { ThreadStructure, ThreadStructureTurnItem } from "./models.ts";

const WORKSPACE_PREPARATION_INPUT = "Preparing workspace";

export function turnItemIsWorkspacePreparation(item: OrchestrationV2TurnItem): boolean {
  return (
    (item.type === "command_execution" && item.input === WORKSPACE_PREPARATION_INPUT) ||
    (item.status === "cancelled" &&
      (item.type === "run_interrupt_request" ||
        item.type === "run_interrupt_result" ||
        (item.type === "error" &&
          item.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE)))
  );
}

/** A reply the provider withdrew after a retry replaced it; it has nothing to show. */
export function turnItemIsWithdrawnReply(item: OrchestrationV2TurnItem): boolean {
  return (
    item.type === "assistant_message" &&
    item.status === "cancelled" &&
    item.text.length === 0 &&
    !item.attachments?.length
  );
}

export function workspacePreparationRetryRunIds(
  runs: ReadonlyArray<
    Pick<OrchestrationV2Run, "id" | "status" | "startedAt" | "workspacePreparation">
  >,
  items: ReadonlyArray<ThreadStructureTurnItem>,
): ReadonlySet<OrchestrationV2Run["id"]> {
  const stoppedRuns = new Map<OrchestrationV2Run["id"], "failed" | "interrupted" | "cancelled">();
  for (const run of runs) {
    if (run.workspacePreparation === undefined) continue;
    if (
      run.status === "failed" ||
      ((run.status === "interrupted" || run.status === "cancelled") &&
        run.startedAt === null &&
        run.workspacePreparation.type === "worktree")
    ) {
      stoppedRuns.set(run.id, run.status);
    }
  }
  const retryable = new Set<OrchestrationV2Run["id"]>();
  if (stoppedRuns.size === 0) return retryable;
  for (const item of items) {
    if (item.runId === null) continue;
    const runStatus = stoppedRuns.get(item.runId);
    if (
      (runStatus === "failed" &&
        item.type === "error" &&
        item.status === "failed" &&
        item.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE) ||
      ((runStatus === "interrupted" || runStatus === "cancelled") &&
        item.type === "command_execution" &&
        item.input === WORKSPACE_PREPARATION_INPUT &&
        item.status === runStatus)
    ) {
      retryable.add(item.runId);
    }
  }
  return retryable;
}

export function pendingWorkspaceRecovery(
  projection: Pick<ThreadStructure, "thread" | "runs" | "turnItems"> | null | undefined,
) {
  if (!projection) return null;
  const retryable = workspacePreparationRetryRunIds(projection.runs, projection.turnItems);
  const run = latestUnheldRun(
    projection.runs.filter((candidate) =>
      candidate.status === "cancelled"
        ? retryable.has(candidate.id)
        : candidate.status !== "queued",
    ),
  );
  if (
    !run ||
    (run.status !== "failed" && run.status !== "interrupted" && run.status !== "cancelled")
  )
    return null;
  return {
    runId: run.id,
    status: run.status,
    message: latestRootProviderFailure(run, projection.turnItems)?.message ?? null,
    retryable:
      projection.thread.archivedAt === null &&
      projection.thread.deletedAt === null &&
      retryable.has(run.id),
  };
}

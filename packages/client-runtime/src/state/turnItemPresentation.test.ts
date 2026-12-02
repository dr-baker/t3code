import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  MessageId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  pendingWorkspaceRecovery,
  turnItemIsWorkspacePreparation,
  workspacePreparationRetryRunIds,
} from "./turnItemPresentation.ts";

import { v2Projection, v2Now } from "./orchestrationV2TestFixtures.ts";

function command(input: string): OrchestrationV2TurnItem {
  const now = DateTime.makeUnsafe("2026-08-03T00:00:00.000Z");
  return {
    id: TurnItemId.make("item-command"),
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: "completed",
    title: "Workspace ready",
    startedAt: now,
    completedAt: now,
    updatedAt: now,
    type: "command_execution",
    input,
    output: "Workspace preparation completed.",
    exitCode: 0,
  };
}

function preparationFailure(
  status: OrchestrationV2TurnItem["status"],
  code: string | null = ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
): OrchestrationV2TurnItem {
  const {
    input: _input,
    output: _output,
    exitCode: _exitCode,
    ...base
  } = command("") as Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;
  return {
    ...base,
    id: TurnItemId.make("item-error"),
    status,
    title: "Workspace preparation failed",
    type: "error",
    failure: { class: "validation_error", message: "fetch failed", code, retryable: false },
  };
}

const worktree = { type: "worktree", baseRef: "main" } as const;
function run(
  status: OrchestrationV2Run["status"],
  workspacePreparation?: typeof worktree,
): OrchestrationV2Run {
  return {
    id: RunId.make("run-1"),
    status,
    threadId: v2Projection.thread.id,
    ordinal: 1,
    providerInstanceId: v2Projection.thread.providerInstanceId,
    modelSelection: v2Projection.thread.modelSelection,
    providerThreadId: null,
    userMessageId: MessageId.make("prompt"),
    rootNodeId: null,
    activeAttemptId: null,
    requestedAt: v2Now,
    startedAt: null,
    completedAt: null,
    checkpointId: null,
    contextHandoffId: null,
    ...(workspacePreparation === undefined ? {} : { workspacePreparation }),
  };
}

describe("turnItemIsWorkspacePreparation", () => {
  it("hides a preparation failure only once a retry cancelled it", () => {
    expect(turnItemIsWorkspacePreparation(preparationFailure("failed"))).toBe(false);
    expect(turnItemIsWorkspacePreparation(preparationFailure("cancelled"))).toBe(true);
    expect(turnItemIsWorkspacePreparation(preparationFailure("cancelled", null))).toBe(false);
  });
});

describe("workspacePreparationRetryRunIds", () => {
  it("offers a retry for an interrupted checkout before the provider starts", () => {
    const stopped = run("interrupted", worktree);
    const interrupted = { ...command("Preparing workspace"), status: "interrupted" as const };
    expect([...workspacePreparationRetryRunIds([stopped], [interrupted])]).toEqual([stopped.id]);
    expect(
      workspacePreparationRetryRunIds(
        [{ ...stopped, startedAt: DateTime.makeUnsafe("2026-08-03T00:00:00.000Z") }],
        [interrupted],
      ).size,
    ).toBe(0);
    expect(workspacePreparationRetryRunIds([stopped], [command("Preparing workspace")]).size).toBe(
      0,
    );
  });

  it("offers a retry while the run still ends in its failed preparation", () => {
    const failure = [preparationFailure("failed")];
    expect([...workspacePreparationRetryRunIds([run("failed", worktree)], failure)]).toEqual([
      RunId.make("run-1"),
    ]);
    expect(workspacePreparationRetryRunIds([run("preparing", worktree)], failure).size).toBe(0);
    expect(workspacePreparationRetryRunIds([run("failed")], failure).size).toBe(0);
    expect(
      workspacePreparationRetryRunIds(
        [run("failed", worktree)],
        [preparationFailure("failed", "provider_crashed")],
      ).size,
    ).toBe(0);
  });
});

it("shows the failed checkout and drops its retry action when the same run prepares again", () => {
  const failed = run("failed", worktree);
  const turnItems = [preparationFailure("failed")];
  expect(
    pendingWorkspaceRecovery({ thread: v2Projection.thread, runs: [failed], turnItems }),
  ).toEqual({
    runId: failed.id,
    status: "failed",
    message: "fetch failed",
    retryable: true,
  });
  expect(
    pendingWorkspaceRecovery({
      thread: v2Projection.thread,
      runs: [run("preparing", worktree)],
      turnItems,
    }),
  ).toBeNull();
});

it("offers the original checkout run after reopen, even with a later cancelled queued message", () => {
  const preparation = run("cancelled", worktree);
  const later = { ...preparation, id: RunId.make("queued-followup"), ordinal: 2 };
  const projection = {
    thread: v2Projection.thread,
    runs: [preparation, later],
    turnItems: [{ ...command("Preparing workspace"), status: "cancelled" as const }],
  };
  expect(pendingWorkspaceRecovery(projection)).toEqual({
    runId: preparation.id,
    status: "cancelled",
    message: null,
    retryable: true,
  });
  for (const lifecycle of [{ archivedAt: v2Now }, { deletedAt: v2Now }]) {
    expect(
      pendingWorkspaceRecovery({
        ...projection,
        thread: { ...projection.thread, ...lifecycle },
      })?.retryable,
    ).toBe(false);
  }
  expect(pendingWorkspaceRecovery({ ...projection, turnItems: [] })).toBeNull();
  expect(
    pendingWorkspaceRecovery({
      ...projection,
      runs: [{ ...preparation, startedAt: v2Now }],
    }),
  ).toBeNull();
});

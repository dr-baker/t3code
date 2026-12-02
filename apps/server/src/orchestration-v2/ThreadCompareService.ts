import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import {
  CommandId,
  MessageId,
  OrchestrationV2StartCompareError,
  ThreadId,
  isActiveCompareHost,
  type ModelSelection,
  type OrchestrationV2Actor,
  type OrchestrationV2CreationSource,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type OrchestrationV2StartCompareFailure,
  type OrchestrationV2StartCompareInput,
  type OrchestrationV2StartCompareResult,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";
import { isActiveRun } from "./CommandPolicy.ts";

import * as ThreadLaunch from "./ThreadLaunchService.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as ThreadMessageIntake from "./ThreadMessageIntake.ts";
import { isForkableSourceRunStatus, forkableSourceRunStatusError } from "./ThreadForkService.ts";

const errorMessageOf = (error: unknown): string => {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "cause" in error &&
    typeof error.cause === "string"
  ) {
    return error.cause;
  }
  return "Failed to start contender.";
};

const contenderLabel = (baseTitle: string, model: string): string => `${baseTitle} · ${model}`;

const fanOutContenders = <S extends { readonly modelSelection: ModelSelection }, E, R>(
  contenders: ReadonlyArray<S>,
  runOne: (spec: S, index: number) => Effect.Effect<ThreadId, E, R>,
) =>
  Effect.forEach(
    contenders,
    (spec, index) =>
      runOne(spec, index).pipe(
        Effect.map((threadId) => ({ ok: true as const, threadId })),
        Effect.catch((cause) =>
          Effect.succeed({
            ok: false as const,
            failure: {
              modelSelection: spec.modelSelection,
              error: errorMessageOf(cause),
            } satisfies OrchestrationV2StartCompareFailure,
          }),
        ),
      ),
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map((outcomes) => {
      const contenderThreadIds: Array<ThreadId> = [];
      const failed: Array<OrchestrationV2StartCompareFailure> = [];
      for (const outcome of outcomes) {
        if (outcome.ok) contenderThreadIds.push(outcome.threadId);
        else failed.push(outcome.failure);
      }
      return { contenderThreadIds, failed };
    }),
  );

const executeStartCompare = Effect.fn("ThreadCompareService.executeStartCompare")(function* (
  input: OrchestrationV2StartCompareInput & {
    readonly createdBy: OrchestrationV2Actor;
    readonly creationSource: OrchestrationV2CreationSource;
  },
  batchKey: string,
) {
  const threads = yield* ThreadManagement.ThreadManagementService;
  const launches = yield* ThreadLaunch.ThreadLaunchService;

  const failCompare = (
    message: string,
    options?: { readonly cause?: unknown; readonly rolledBack?: boolean },
  ) =>
    new OrchestrationV2StartCompareError({
      commandId: input.commandId,
      message,
      ...(options?.rolledBack ? { rolledBack: true } : {}),
      ...(options?.cause === undefined ? {} : { cause: options.cause }),
    });

  const readShell = (threadId: ThreadId) =>
    threads
      .getThreadShell(threadId)
      .pipe(Effect.mapError((cause) => failCompare(errorMessageOf(cause), { cause })));
  const readAttached = Effect.fnUntraced(function* (
    hostThreadId: ThreadId,
    projectId: ProjectId,
    child: OrchestrationV2ThreadShell | null,
  ) {
    const parent = yield* readShell(hostThreadId);
    const sourceRunId = input.mode === "fork" ? input.sourceRunId : null;
    if (
      parent?.projectId !== projectId ||
      parent.archivedAt !== null ||
      child?.projectId !== projectId ||
      child.archivedAt !== null ||
      child.lineage.compare !== true ||
      child.lineage.parentThreadId !== hostThreadId ||
      parent.compare?.sourceRunId !== sourceRunId ||
      parent.compare.selectedWinnerThreadId !== null ||
      !parent.compare.contenderThreadIds.includes(child.id) ||
      (child.forkedFrom === null
        ? sourceRunId !== null
        : child.forkedFrom.type !== "run" ||
          child.forkedFrom.threadId !== hostThreadId ||
          child.forkedFrom.runId !== sourceRunId)
    ) {
      return yield* failCompare("The thread is no longer a contender in this comparison.");
    }
    return child;
  });

  const buildInitialMessage = (
    index: number,
    specText: string | undefined,
    baseMessage: typeof input.initialMessage,
  ) =>
    baseMessage === undefined
      ? undefined
      : {
          messageId: MessageId.make(`${input.commandId}:c:${index + 1}:msg`),
          text: specText ?? baseMessage.text,
          attachments: baseMessage.attachments,
          ...(baseMessage.context === undefined ? {} : { context: baseMessage.context }),
        };

  if (input.mode === "new") {
    yield* launches
      .checkWorktreeBase({
        commandId: input.commandId,
        projectId: input.projectId,
        workspaceStrategy: input.workspaceStrategy,
      })
      .pipe(
        Effect.mapError((cause) => failCompare(errorMessageOf(cause), { cause, rolledBack: true })),
      );

    const hostThreadId = input.hostThreadId ?? ThreadId.make(`compare:${batchKey}`);
    const hostClaim = yield* threads
      .dispatch({
        type: "thread.create",
        commandId: CommandId.make(`${input.commandId}:host`),
        threadId: hostThreadId,
        projectId: input.projectId,
        title: input.title,
        modelSelection: input.contenders[0]!.modelSelection,
        runtimeMode: input.runtimeMode,
        interactionMode: input.interactionMode,
        branch:
          input.workspaceStrategy.type === "worktree"
            ? input.workspaceStrategy.baseRef
            : (input.workspaceStrategy.branch ?? null),
        worktreePath:
          input.workspaceStrategy.type === "existing_worktree"
            ? input.workspaceStrategy.worktreePath
            : null,
        compare: { contenderThreadIds: [], sourceRunId: null, selectedWinnerThreadId: null },
        createdBy: input.createdBy,
        creationSource: input.creationSource,
      })
      .pipe(
        Effect.catch((cause) =>
          readShell(hostThreadId).pipe(
            Effect.flatMap((host) =>
              Effect.fail(failCompare(errorMessageOf(cause), { cause, rolledBack: host === null })),
            ),
          ),
        ),
      );

    const host = yield* readShell(hostThreadId);
    if (
      !hostClaim.storedEvents.some(
        ({ event }) =>
          event.type === "thread.created" &&
          event.threadId === hostThreadId &&
          event.payload.compare != null,
      ) ||
      host?.projectId !== input.projectId ||
      host.archivedAt !== null ||
      host.compare?.sourceRunId !== null ||
      host.compare.selectedWinnerThreadId !== null
    ) {
      return yield* failCompare("This thread no longer owns the comparison.");
    }

    const { contenderThreadIds, failed } = yield* fanOutContenders(
      input.contenders,
      (spec, index) =>
        Effect.gen(function* () {
          const contenderId = ThreadId.make(`${hostThreadId}:c${index + 1}`);
          const existing = yield* readShell(contenderId);
          if (existing) yield* readAttached(hostThreadId, input.projectId, existing);
          yield* ThreadMessageIntake.launchThread({
            commandId: CommandId.make(`${input.commandId}:c:${index + 1}`),
            threadId: contenderId,
            compareParentThreadId: hostThreadId,
            projectId: input.projectId,
            title: contenderLabel(input.title, spec.modelSelection.model),
            generateTitle: false,
            modelSelection: spec.modelSelection,
            runtimeMode: input.runtimeMode,
            interactionMode: input.interactionMode,
            workspaceStrategy: input.workspaceStrategy,
            initialMessage: buildInitialMessage(index, spec.text, input.initialMessage)!,
            createdBy: input.createdBy,
            creationSource: input.creationSource,
          });
          return contenderId;
        }),
    );

    if (contenderThreadIds.length === 0) {
      yield* threads
        .dispatch({
          type: "thread.delete",
          commandId: CommandId.make(`${input.commandId}:host:cleanup`),
          threadId: hostThreadId,
          onlyIfUnused: true,
        })
        .pipe(Effect.ignore);
      const shell = yield* readShell(hostThreadId);
      return yield* failCompare(
        failed[0]?.error ?? "None of the selected models could be started.",
        {
          rolledBack: shell === null,
        },
      );
    }

    return { hostThreadId, contenderThreadIds, failed } satisfies OrchestrationV2StartCompareResult;
  }

  const hostRecords = yield* threads
    .getThreadRecords(input.hostThreadId, ["runs", "runtimeRequests"])
    .pipe(
      Effect.mapError((cause) => failCompare(errorMessageOf(cause), { cause, rolledBack: true })),
    );
  const host = hostRecords.thread;
  if (host.deletedAt !== null || host.archivedAt !== null) {
    return yield* failCompare("Compare requires an active host thread.", { rolledBack: true });
  }
  if (
    host.lineage.sideChat === true ||
    host.lineage.compare === true ||
    host.lineage.relationshipToParent === "subagent" ||
    host.delegatedFrom !== undefined
  ) {
    return yield* failCompare("Compare cannot be started from a nested thread.", {
      rolledBack: true,
    });
  }
  const forkBatchPrefix = `${input.hostThreadId}:cmp:${batchKey}:`;
  const activeHostCompare = isActiveCompareHost(host) ? host.compare : null;
  const isResumingSameBatch =
    activeHostCompare != null &&
    activeHostCompare.contenderThreadIds.every((id) => id.startsWith(forkBatchPrefix));
  if (activeHostCompare != null && !isResumingSameBatch) {
    return yield* failCompare("This thread already has an active model comparison.", {
      rolledBack: true,
    });
  }
  if (!isResumingSameBatch) {
    if (hostRecords.runs.some((run) => isActiveRun(run) || run.status === "queued")) {
      return yield* failCompare(
        "Wait for active or queued runs on this thread to finish before starting a comparison.",
        { rolledBack: true },
      );
    }
    if (hostRecords.runtimeRequests.some((request) => request.status === "pending")) {
      return yield* failCompare(
        "Resolve pending approvals or questions on this thread before starting a comparison.",
        { rolledBack: true },
      );
    }
  }
  const sourceRun = hostRecords.runs.find((run) => run.id === input.sourceRunId);
  if (!sourceRun) {
    return yield* failCompare("The selected turn could not be found.", { rolledBack: true });
  }
  if (!isForkableSourceRunStatus(sourceRun.status)) {
    return yield* failCompare(forkableSourceRunStatusError(sourceRun), { rolledBack: true });
  }

  yield* launches
    .checkWorktreeBase({
      commandId: input.commandId,
      projectId: host.projectId,
      workspaceStrategy: input.workspaceStrategy,
    })
    .pipe(
      Effect.mapError((cause) => failCompare(errorMessageOf(cause), { cause, rolledBack: true })),
    );
  const clearWorktree =
    input.workspaceStrategy.type === "worktree" ||
    (input.workspaceStrategy.type === "root" && host.worktreePath !== null);
  const pendingWorkspacePreparation = input.workspaceStrategy.type === "worktree";
  const needsLaunch =
    input.initialMessage !== undefined ||
    input.workspaceStrategy.type === "worktree" ||
    (input.workspaceStrategy.type === "existing_worktree" &&
      host.worktreePath !== input.workspaceStrategy.worktreePath) ||
    (input.workspaceStrategy.type === "root" && host.worktreePath !== null);

  const { contenderThreadIds, failed } = yield* fanOutContenders(input.contenders, (spec, index) =>
    Effect.gen(function* () {
      const contenderId = ThreadId.make(`${forkBatchPrefix}${index + 1}`);
      const contenderTitle = contenderLabel(host.title, spec.modelSelection.model);
      const fork = yield* threads.dispatch({
        type: "thread.fork",
        commandId: CommandId.make(`${input.commandId}:fork:${index + 1}`),
        sourceThreadId: input.hostThreadId,
        targetThreadId: contenderId,
        sourcePoint: { type: "run", runId: input.sourceRunId },
        title: contenderTitle,
        compare: true,
        modelSelection: spec.modelSelection,
        clearWorktree,
        ...(pendingWorkspacePreparation ? { pendingWorkspacePreparation: true } : {}),
        createdBy: input.createdBy,
        creationSource: input.creationSource,
      });
      if (
        !fork.storedEvents.some(
          ({ event }) =>
            event.type === "context-transfer.created" &&
            event.payload.type === "fork" &&
            event.payload.sourceThreadId === host.id &&
            event.payload.targetThreadId === contenderId,
        )
      ) {
        return yield* failCompare("The command belongs to a different fork.");
      }
      const contender = yield* readAttached(host.id, host.projectId, yield* readShell(contenderId));

      if (needsLaunch) {
        const initialMessage = buildInitialMessage(index, spec.text, input.initialMessage);
        const blankWorkspaceAlreadyReady =
          initialMessage === undefined &&
          fork.replayed === true &&
          contender.pendingWorkspacePreparation !== true &&
          (input.workspaceStrategy.type !== "worktree" || contender.worktreePath !== null);
        if (!blankWorkspaceAlreadyReady) {
          yield* ThreadMessageIntake.launchThread({
            commandId: CommandId.make(`${input.commandId}:launch:${index + 1}`),
            threadId: contenderId,
            reuseExistingThread: true,
            projectId: host.projectId,
            title: contenderTitle,
            generateTitle: false,
            modelSelection: spec.modelSelection,
            runtimeMode: host.runtimeMode,
            interactionMode: host.interactionMode,
            workspaceStrategy: input.workspaceStrategy,
            awaitWorkspacePreparation: initialMessage === undefined,
            ...(initialMessage === undefined ? {} : { initialMessage }),
            createdBy: input.createdBy,
            creationSource: input.creationSource,
          }).pipe(
            Effect.tapError(() =>
              threads
                .dispatch({
                  type: "thread.delete",
                  commandId: CommandId.make(`${input.commandId}:fork-cleanup:${index + 1}`),
                  threadId: contenderId,
                  onlyIfUnused: true,
                })
                .pipe(Effect.ignore),
            ),
          );
        }
      }
      return contenderId;
    }),
  );

  if (contenderThreadIds.length === 0) {
    const current = yield* threads
      .getThreadRecords(input.hostThreadId, [])
      .pipe(Effect.mapError((cause) => failCompare(errorMessageOf(cause), { cause })));
    return yield* failCompare(failed[0]?.error ?? "None of the selected models could be forked.", {
      rolledBack: !current.thread.compare?.contenderThreadIds.some((id) =>
        id.startsWith(forkBatchPrefix),
      ),
    });
  }

  return {
    hostThreadId: input.hostThreadId,
    contenderThreadIds,
    failed,
  } satisfies OrchestrationV2StartCompareResult;
});

export class ThreadCompareService extends Context.Service<
  ThreadCompareService,
  {
    readonly startCompare: (
      input: Parameters<typeof executeStartCompare>[0],
    ) => Effect.Effect<OrchestrationV2StartCompareResult, OrchestrationV2StartCompareError>;
  }
>()("t3/orchestration-v2/ThreadCompareService") {}

export const layer = Layer.effect(
  ThreadCompareService,
  Effect.gen(function* () {
    const context =
      yield* Effect.context<Effect.Services<ReturnType<typeof executeStartCompare>>>();
    const commands = yield* ThreadCommandExecutor.ThreadCommandExecutor;
    const digest = yield* Digest.Digest;
    const startCompare: ThreadCompareService["Service"]["startCompare"] = Effect.fn(
      "ThreadCompareService.startCompare",
    )(function* (input) {
      const batchKey = yield* digest
        .digest(Digest.sha256, new TextEncoder().encode(input.commandId))
        .pipe(
          Effect.map((bytes) => Hex.encode(bytes).slice(0, 24)),
          Effect.orDie,
        );
      const hostId = input.hostThreadId ?? ThreadId.make(`compare:${batchKey}`);
      return yield* commands.withCompareLock(
        hostId,
        executeStartCompare(input, batchKey).pipe(Effect.provide(context)),
      );
    });
    return ThreadCompareService.of({ startCompare });
  }),
).pipe(Layer.provide(ThreadCommandExecutor.layer));

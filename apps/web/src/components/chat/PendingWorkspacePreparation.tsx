import { pendingWorkspaceRecovery } from "@t3tools/client-runtime/state/turn-item-presentation";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CircleAlertIcon, RotateCcwIcon } from "lucide-react";

import { useQuietThreadProjection } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { WorkLogRow } from "./WorkLog";
import { useRetryWorkspacePreparation } from "./useWorktreeSetup";

export function PendingWorkspacePreparation({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const detail = useQuietThreadProjection(threadRef);
  const recovery = pendingWorkspaceRecovery(detail?.projection);
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const retry = useRetryWorkspacePreparation(threadRef);
  return (
    <div className="min-h-0 overflow-auto p-4">
      {recovery ? (
        <WorkLogRow
          wrapLabel
          icon={<CircleAlertIcon className="size-4 text-destructive" />}
          label={
            recovery.status !== "failed"
              ? gt("Worktree setup cancelled")
              : gt("Worktree setup failed")
          }
        >
          {recovery.message ? (
            <p className="ms-7 whitespace-pre-wrap break-words py-1 text-sm">{recovery.message}</p>
          ) : null}
          {canOperate && recovery.retryable ? (
            <Button size="xs" variant="outline" onClick={() => retry(recovery.runId)}>
              <RotateCcwIcon aria-hidden />
              <T>Retry</T>
            </Button>
          ) : null}
        </WorkLogRow>
      ) : (
        <span role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner size="sm" />
          <T>Setting up worktree…</T>
        </span>
      )}
    </div>
  );
}

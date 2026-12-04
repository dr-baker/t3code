import { useThreadWorktreePath } from "./use-thread-detail";
import { useThreadSelection, type ThreadSelectionState } from "./use-thread-selection";
import { resolvePreferredThreadWorktreePath } from "../features/terminal/terminalLaunchContext";

export function useSelectedThreadWorktree() {
  return useThreadWorktree(useThreadSelection());
}

export function useThreadWorktree({
  selectedThread,
  selectedThreadProject,
  selectedThreadDetailRef,
}: ThreadSelectionState) {
  const detailWorktreePath = useThreadWorktreePath(selectedThreadDetailRef);

  const selectedThreadWorktreePath = resolvePreferredThreadWorktreePath({
    threadShellWorktreePath: selectedThread?.worktreePath ?? null,
    threadDetailWorktreePath: detailWorktreePath,
  });

  return {
    selectedThreadWorktreePath,
    selectedThreadCwd: selectedThreadWorktreePath ?? selectedThreadProject?.workspaceRoot ?? null,
  };
}

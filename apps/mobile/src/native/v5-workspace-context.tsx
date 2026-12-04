import { createContext, use, useSyncExternalStore } from "react";

import type { InspectorContent } from "../features/layout/inspector-panes";
import type { NativeLayoutMetrics } from "../lib/reserved-regions";

export const NativeWorkspaceModeContext = createContext(false);
/**
 * Each workspace tab slot renders the same routes, so header options a screen sets are kept per
 * slot (by route key) instead of on the shared route: a slot's header then never shows options
 * another slot set, and switching tabs has nothing left to update.
 */
export function createWorkspaceSlotOptions() {
  let snapshot: ReadonlyMap<string, object> = new Map();
  const listeners = new Set<() => void>();
  return {
    headers: {
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    set(routeKey: string, options: object) {
      const previous = snapshot.get(routeKey);
      if (
        previous &&
        Object.keys(options).every(
          (key) =>
            Object.hasOwn(previous, key) &&
            Object.is(Reflect.get(previous, key), Reflect.get(options, key)),
        )
      )
        return;
      snapshot = new Map(snapshot).set(routeKey, { ...previous, ...options });
      for (const listener of listeners) listener();
    },
  };
}

type WorkspaceSlotOptions = ReturnType<typeof createWorkspaceSlotOptions>;
export const WorkspaceSlotOptionsContext = createContext<{
  readonly set: WorkspaceSlotOptions["set"];
  // The inspector supplies its own bar and only needs the writer here.
  readonly headers?: WorkspaceSlotOptions["headers"];
} | null>(null);

const noSubscription = () => () => {};

export function useSlotScreenOptions<Options extends object>(
  routeKey: string | undefined,
  base: Options,
): Options {
  const headers = use(WorkspaceSlotOptionsContext)?.headers;
  const own = useSyncExternalStore(headers?.subscribe ?? noSubscription, () =>
    routeKey === undefined ? undefined : headers?.getSnapshot().get(routeKey),
  );
  return own ? { ...base, ...own } : base;
}

/** Retained tabs must not update another tab's navigation options. */
export const NativeWorkspaceTabActivityContext = createContext<{
  readonly active: boolean;
  readonly isActive: () => boolean;
  /**
   * A tab not shown yet mounts only its header, so UIKit can put it in the window once before
   * the first visit; it writes header options while inactive and loads nothing.
   */
  readonly headerOnly?: boolean;
} | null>(null);
/**
 * What the shown workspace tab measured per column. UIKit lays out bars and safe areas only for
 * the selected tab, so a tab that hasn't been shown yet starts from these instead.
 */
export const WorkspaceColumnMetricsContext = createContext<{
  readonly byColumn: ReadonlyMap<string, NativeLayoutMetrics>;
  readonly publish: (column: string, metrics: NativeLayoutMetrics) => void;
} | null>(null);
export const NativePrimaryColumnContext = createContext<{
  readonly presented: boolean;
  readonly selectedThreadKey: string | null;
  readonly selectedPullRequestKey: string | null;
  readonly selectedIssueKey: string | null;
} | null>(null);
export const NativeWorkspaceInspectorContext = createContext<{
  readonly content: InspectorContent | undefined;
  readonly visible: boolean;
}>({ content: undefined, visible: false });

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentThreadStateAtom } from "~/state/threads";

const INTENT_DELAY_MS = 150;
// A tap leaves the row before its click opens the thread, so the hold outlives the pointer.
const RELEASE_DELAY_MS = 1_000;

/**
 * Loads a thread's detail once the pointer rests on its trigger, or at pointerdown, so the click
 * renders the timeline in its first frame instead of an empty one. The opened thread holds its own
 * subscription, so the trigger lets go soon after the pointer leaves.
 */
export function useThreadIntentPrefetch(target: ScopedThreadRef | (() => ScopedThreadRef | null)) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef<{ key: string; release: () => void } | null>(null);
  const stop = () => {
    clearTimeout(timer.current);
    held.current?.release();
    held.current = null;
  };
  const start = () => {
    clearTimeout(timer.current);
    const threadRef = typeof target === "function" ? target() : target;
    if (threadRef === null) {
      stop();
      return;
    }
    const key = scopedThreadKey(threadRef);
    if (held.current?.key === key) return;
    held.current?.release();
    held.current = {
      key,
      release: appAtomRegistry.mount(
        environmentThreadStateAtom(threadRef.environmentId, threadRef.threadId),
      ),
    };
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases a held thread subscription when the trigger unmounts
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      held.current?.release();
      held.current = null;
    },
    [],
  );
  return {
    onPointerEnter: (event: React.PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(timer.current);
      timer.current = setTimeout(start, held.current === null ? INTENT_DELAY_MS : 0);
    },
    onPointerLeave: () => {
      clearTimeout(timer.current);
      if (held.current !== null) timer.current = setTimeout(stop, RELEASE_DELAY_MS);
    },
    onPointerDown: start,
  };
}

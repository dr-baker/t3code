import type { AnyRouter } from "@tanstack/react-router";

import type { HistoryDirection } from "../navigationHistory";
import { resolveThreadRouteTarget } from "../threadRoutes";
import "./historySwipeTransition.css";

const MOTION = {
  maxDragFraction: 0.22,
  snapBackMs: 140,
  routeRenderBudgetMs: 64,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
};

type TransitionScope = HTMLElement & {
  startViewTransition(update: ViewTransitionUpdateCallback): ViewTransition;
};

function supportsScopedTransition(element: HTMLElement): element is TransitionScope {
  return "startViewTransition" in element && typeof element.startViewTransition === "function";
}

function getAdjacentThread(router: AnyRouter, direction: HistoryDirection) {
  const current = window.navigation?.currentEntry;
  if (!current) return null;
  const next = window.navigation.entries()[current.index + (direction === "back" ? -1 : 1)];
  if (!next?.sameDocument || !next.url) return null;
  const pathname = new URL(next.url).hash.slice(1).split(/[?#]/, 1)[0];
  if (!pathname || pathname === router.state.location.pathname) return null;
  const target = resolveThreadRouteTarget(router.matchRoutes(pathname, {}).at(-1)?.params ?? {});
  return target?.kind === "server" ? { current, next } : null;
}

export function startHistorySwipeMotion(
  router: AnyRouter,
  direction: HistoryDirection,
  triggerDistance: number,
  initialOffset: number,
) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const content = document.querySelector<HTMLElement>("[data-history-swipe-content]");
  const pane = content?.parentElement;
  if (
    !content ||
    !pane?.matches('main[data-slot="sidebar-inset"]:not([inert])') ||
    !supportsScopedTransition(pane) ||
    pane.querySelector("webview")
  ) {
    return null;
  }
  const entries = getAdjacentThread(router, direction);
  if (!entries) return null;
  const { current, next } = entries;
  const maxDistance = Math.max(triggerDistance, pane.clientWidth * MOTION.maxDragFraction);
  const sign = direction === "back" ? 1 : -1;
  let offset = initialOffset;
  let paintedOffset = initialOffset;
  if (initialOffset !== 0) content.style.transform = `translateX(${initialOffset}px)`;
  let frame: number | null = null;
  let snapBack: Animation | undefined;
  let transition: ViewTransition | undefined;
  let interrupted = false;
  let finishWaiting: (() => void) | undefined;

  const stopTracking = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    content.style.removeProperty("transform");
  };
  const clearTransition = () => {
    delete pane.dataset.historySwipe;
    pane.style.removeProperty("--history-swipe-offset");
  };
  const cancel = async () => {
    const offset = content.style.transform;
    stopTracking();
    if (offset) {
      snapBack = content.animate([{ transform: offset }, { transform: "none" }], {
        duration: MOTION.snapBackMs,
        easing: MOTION.easing,
      });
      await snapBack.finished.catch(() => undefined);
    }
  };
  const commit = async (navigate: () => void) => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (!pane.isConnected || content.parentElement !== pane) {
      stopTracking();
      navigate();
      return;
    }
    // Capture the pane in its last painted position so the slide starts where the drag left it.
    pane.dataset.historySwipe = direction;
    if (paintedOffset * sign < 0) stopTracking();
    pane.style.setProperty("--history-swipe-offset", `${Math.max(0, paintedOffset * sign)}px`);
    const update = () => {
      if (!interrupted) stopTracking();
      if (window.navigation.currentEntry?.key !== current.key) {
        transition?.skipTransition();
        return;
      }
      if (interrupted) {
        navigate();
        return;
      }
      return new Promise<void>((resolve) => {
        const finish = () => {
          finishWaiting = undefined;
          clearTimeout(timeout);
          unsubscribe();
          resolve();
        };
        const unsubscribe = router.subscribe("onRendered", () => {
          if (
            window.navigation.currentEntry?.key !== next.key ||
            !pane.querySelector("[data-history-swipe-content]") ||
            pane.querySelector("webview")
          ) {
            transition?.skipTransition();
          }
          finish();
        });
        // A cold route can stay pending after the history entry changes. Thaw the pane promptly.
        const timeout = window.setTimeout(() => {
          transition?.skipTransition();
          finish();
        }, MOTION.routeRenderBudgetMs);
        finishWaiting = finish;
        navigate();
      });
    };

    try {
      transition = pane.startViewTransition(update);
      void transition.ready.catch(() => undefined);
      const clearIfActive = () => {
        if (!interrupted) clearTransition();
      };
      await transition.finished.then(clearIfActive, clearIfActive);
    } catch {
      clearTransition();
      stopTracking();
      navigate();
    }
  };
  return {
    track(nextDistance: number) {
      offset = Math.max(-maxDistance, Math.min(maxDistance, initialOffset + sign * nextDistance));
      if (offset === paintedOffset && frame === null) return;
      frame ??= requestAnimationFrame(() => {
        frame = null;
        paintedOffset = offset;
        content.style.transform = `translateX(${offset}px)`;
      });
    },
    commit,
    cancel,
    interrupt() {
      const settlingOffset =
        snapBack?.playState === "running"
          ? new DOMMatrix(getComputedStyle(content).transform).m41
          : 0;
      interrupted = true;
      stopTracking();
      snapBack?.cancel();
      if (transition) {
        transition.skipTransition();
        clearTransition();
      }
      finishWaiting?.();
      return settlingOffset;
    },
  };
}

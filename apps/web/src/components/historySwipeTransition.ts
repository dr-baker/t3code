import type { AnyRouter } from "@tanstack/react-router";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";

import type { HistoryDirection } from "../navigationHistory";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadStateAtom } from "../state/threads";
import { resolveThreadRouteTarget } from "../threadRoutes";
import "./historySwipeTransition.css";

const MOTION = {
  maxDragFraction: 0.22,
  peekDragFraction: 0.85,
  parallaxFraction: 0.25,
  scrimMaxOpacity: 0.12,
  snapBackMs: 140,
  routeRenderBudgetMs: 120,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
};

const MAX_PANE_SNAPSHOTS = 8;

interface PaneSnapshot {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly dark: boolean;
}

interface SwipeBackdrop {
  readonly root: HTMLDivElement;
  readonly img: HTMLImageElement;
  readonly scrim: HTMLDivElement;
}

const paneSnapshots = new Map<string, PaneSnapshot>();
let captureInFlight = false;

function isDarkTheme(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getSwipePane(): { content: HTMLElement; pane: HTMLElement } | null {
  const content = document.querySelector<HTMLElement>("[data-history-swipe-content]");
  const pane = content?.parentElement;
  if (
    !content ||
    !pane?.matches('main[data-slot="sidebar-inset"]:not([inert])') ||
    pane.querySelector("webview")
  ) {
    return null;
  }
  return { content, pane };
}

function storePaneSnapshot(pathname: string, snapshot: PaneSnapshot) {
  const previous = paneSnapshots.get(pathname);
  if (previous) {
    URL.revokeObjectURL(previous.url);
    paneSnapshots.delete(pathname);
  }
  paneSnapshots.set(pathname, snapshot);
  while (paneSnapshots.size > MAX_PANE_SNAPSHOTS) {
    const oldest = paneSnapshots.entries().next().value;
    if (!oldest) break;
    URL.revokeObjectURL(oldest[1].url);
    paneSnapshots.delete(oldest[0]);
  }
}

function getMatchingPaneSnapshot(pathname: string, pane: HTMLElement): PaneSnapshot | null {
  const snapshot = paneSnapshots.get(pathname);
  if (!snapshot) return null;
  if (
    snapshot.dark !== isDarkTheme() ||
    Math.abs(snapshot.width - pane.clientWidth) > 8 ||
    Math.abs(snapshot.height - pane.clientHeight) > 48
  ) {
    return null;
  }
  return snapshot;
}

export function clearHistorySwipeSnapshots() {
  for (const snapshot of paneSnapshots.values()) URL.revokeObjectURL(snapshot.url);
  paneSnapshots.clear();
}

export async function captureCurrentPaneSnapshot(router: AnyRouter): Promise<void> {
  const captureWindowRect = window.desktopBridge?.captureWindowRect;
  if (
    !captureWindowRect ||
    captureInFlight ||
    document.visibilityState !== "visible" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  const elements = getSwipePane();
  if (!elements) return;
  const { content, pane } = elements;
  if (
    pane.dataset.historySwipe ||
    content.style.transform ||
    pane.querySelector('[data-timeline-loading="true"]')
  ) {
    return;
  }
  const pathname = router.state.location.pathname;
  const target = resolveThreadRouteTarget(router.matchRoutes(pathname, {}).at(-1)?.params ?? {});
  if (target?.kind !== "server") return;
  const rect = pane.getBoundingClientRect();
  if (rect.width < 100 || rect.height < 100) return;
  const dark = isDarkTheme();

  captureInFlight = true;
  try {
    const bytes = await captureWindowRect({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    });
    if (
      !bytes ||
      bytes.byteLength === 0 ||
      router.state.location.pathname !== pathname ||
      pane.dataset.historySwipe ||
      content.style.transform
    ) {
      return;
    }
    const blob = new Blob([bytes as BlobPart], { type: "image/jpeg" });
    storePaneSnapshot(pathname, {
      url: URL.createObjectURL(blob),
      width: rect.width,
      height: rect.height,
      dark,
    });
  } catch {
    // Snapshot capture is best-effort; swipes fall back cleanly without it.
  } finally {
    captureInFlight = false;
  }
}

function mountSwipeBackdrop(pane: HTMLElement, url: string): SwipeBackdrop {
  const root = document.createElement("div");
  root.dataset.historySwipeBackdrop = "";
  root.setAttribute("aria-hidden", "true");
  const img = document.createElement("img");
  img.src = url;
  img.alt = "";
  img.decoding = "sync";
  const scrim = document.createElement("div");
  scrim.dataset.historySwipeScrim = "";
  root.append(img, scrim);
  pane.prepend(root);
  return { root, img, scrim };
}

type TransitionScope = HTMLElement & {
  startViewTransition(update: ViewTransitionUpdateCallback): ViewTransition;
};

function supportsScopedTransition(element: HTMLElement): element is TransitionScope {
  return "startViewTransition" in element && typeof element.startViewTransition === "function";
}

function isThreadStateReady(
  result: AsyncResult.AsyncResult<EnvironmentThreadState, unknown>,
): boolean {
  if (!AsyncResult.isSuccess(result)) return false;
  const { status, data, error } = result.value;
  return Option.isSome(data) || status === "live" || status === "deleted" || Option.isSome(error);
}

export function getAdjacentHistoryThread(router: AnyRouter, direction: HistoryDirection) {
  const current = window.navigation?.currentEntry;
  if (!current) return null;
  const next = window.navigation.entries()[current.index + (direction === "back" ? -1 : 1)];
  if (!next?.sameDocument || !next.url) return null;
  const url = new URL(next.url);
  const pathname = (url.hash.startsWith("#/") ? url.hash.slice(1) : url.pathname).split(
    /[?#]/,
    1,
  )[0];
  if (!pathname || pathname === router.state.location.pathname) return null;
  const target = resolveThreadRouteTarget(router.matchRoutes(pathname, {}).at(-1)?.params ?? {});
  return target?.kind === "server"
    ? { current, next, pathname, threadRef: target.threadRef }
    : null;
}

export function startHistorySwipeMotion(
  router: AnyRouter,
  direction: HistoryDirection,
  triggerDistance: number,
  initialOffset: number,
) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const elements = getSwipePane();
  if (!elements || !supportsScopedTransition(elements.pane)) {
    return null;
  }
  const { content, pane } = elements;
  const entries = getAdjacentHistoryThread(router, direction);
  if (!entries) return null;
  const { current, next, pathname, threadRef } = entries;
  const stateAtom = environmentThreadStateAtom(threadRef.environmentId, threadRef.threadId);
  const snapshot = getMatchingPaneSnapshot(pathname, pane);
  const backdrop = snapshot ? mountSwipeBackdrop(pane, snapshot.url) : null;
  const paneWidth = Math.max(1, pane.clientWidth);
  const dragFraction = backdrop ? MOTION.peekDragFraction : MOTION.maxDragFraction;
  const maxDistance = Math.max(triggerDistance, paneWidth * dragFraction);
  const sign = direction === "back" ? 1 : -1;
  let offset = initialOffset;
  let paintedOffset = initialOffset;

  const paintDrag = (nextOffset: number) => {
    content.style.transform = `translateX(${nextOffset}px)`;
    if (backdrop) {
      content.dataset.historySwipeDragging = direction;
      const absOffset = Math.min(paneWidth, Math.abs(nextOffset));
      const parallax = -sign * Math.round((paneWidth - absOffset) * MOTION.parallaxFraction);
      backdrop.img.style.transform = `translateX(${parallax}px)`;
      backdrop.scrim.style.opacity = String(MOTION.scrimMaxOpacity * (1 - absOffset / paneWidth));
    }
  };
  if (initialOffset !== 0 || backdrop) paintDrag(initialOffset);
  let frame: number | null = null;
  let snapBack: Animation | undefined;
  let snapBackBackdrop: Animation | undefined;
  let snapBackScrim: Animation | undefined;
  let transition: ViewTransition | undefined;
  let interrupted = false;
  let finishWaiting: (() => void) | undefined;

  const removeBackdrop = () => {
    backdrop?.root.remove();
  };
  const stopTracking = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    content.style.removeProperty("transform");
    delete content.dataset.historySwipeDragging;
  };
  const clearTransition = () => {
    delete pane.dataset.historySwipe;
    delete pane.dataset.historySwipePeek;
    pane.style.removeProperty("--history-swipe-offset");
  };
  const cancel = async () => {
    const currentTransform = content.style.transform;
    const currentBackdropTransform = backdrop?.img.style.transform;
    const currentScrimOpacity = backdrop?.scrim.style.opacity;
    stopTracking();
    if (currentTransform) {
      const options = { duration: MOTION.snapBackMs, easing: MOTION.easing };
      snapBack = content.animate([{ transform: currentTransform }, { transform: "none" }], options);
      if (backdrop && currentBackdropTransform) {
        const restParallax = -sign * Math.round(paneWidth * MOTION.parallaxFraction);
        snapBackBackdrop = backdrop.img.animate(
          [{ transform: currentBackdropTransform }, { transform: `translateX(${restParallax}px)` }],
          options,
        );
        snapBackScrim = backdrop.scrim.animate(
          [
            { opacity: Number(currentScrimOpacity ?? MOTION.scrimMaxOpacity) },
            { opacity: MOTION.scrimMaxOpacity },
          ],
          options,
        );
      }
      await snapBack.finished.catch(() => undefined);
    }
    removeBackdrop();
  };
  const commit = async (navigate: () => void) => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (!pane.isConnected || content.parentElement !== pane) {
      stopTracking();
      removeBackdrop();
      navigate();
      return;
    }
    // Capture the pane in its last painted position so the slide starts where the drag left it.
    pane.dataset.historySwipe = direction;
    if (backdrop) pane.dataset.historySwipePeek = "true";
    if (paintedOffset * sign < 0) stopTracking();
    pane.style.setProperty("--history-swipe-offset", `${Math.max(0, paintedOffset * sign)}px`);
    const update = () => {
      if (!interrupted) {
        stopTracking();
        removeBackdrop();
      }
      if (window.navigation.currentEntry?.key !== current.key) {
        transition?.skipTransition();
        return;
      }
      if (interrupted) {
        navigate();
        return;
      }
      return new Promise<void>((resolve) => {
        let unsubscribeRoute: (() => void) | undefined;
        let unsubscribeThread: (() => void) | undefined;
        let paintFrame: number | undefined;
        const finish = () => {
          finishWaiting = undefined;
          clearTimeout(timeout);
          if (paintFrame !== undefined) {
            cancelAnimationFrame(paintFrame);
            paintFrame = undefined;
          }
          unsubscribeThread?.();
          unsubscribeThread = undefined;
          unsubscribeRoute?.();
          unsubscribeRoute = undefined;
          resolve();
        };
        const isCaptureReady = () =>
          window.navigation.currentEntry?.key === next.key &&
          pane.querySelector("[data-history-swipe-content]") !== null &&
          pane.querySelector("webview") === null &&
          pane.querySelector('[data-timeline-loading="true"]') === null;
        const finishAfterPaint = () => {
          paintFrame = undefined;
          if (!isCaptureReady()) transition?.skipTransition();
          finish();
        };
        unsubscribeRoute = router.subscribe("onRendered", () => {
          unsubscribeRoute?.();
          unsubscribeRoute = undefined;
          if (
            window.navigation.currentEntry?.key !== next.key ||
            pane.querySelector("webview") !== null
          ) {
            transition?.skipTransition();
            finish();
            return;
          }
          if (isCaptureReady()) {
            finish();
            return;
          }
          if (isThreadStateReady(appAtomRegistry.get(stateAtom))) {
            transition?.skipTransition();
            finish();
            return;
          }
          // Wait for a cold thread's warmed snapshot so the transition slides the chat in, not an empty loader.
          unsubscribeThread = appAtomRegistry.subscribe(stateAtom, (result) => {
            if (!isThreadStateReady(result)) return;
            unsubscribeThread?.();
            unsubscribeThread = undefined;
            paintFrame = requestAnimationFrame(finishAfterPaint);
          });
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
      removeBackdrop();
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
        paintDrag(offset);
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
      snapBackBackdrop?.cancel();
      snapBackScrim?.cancel();
      removeBackdrop();
      if (transition) {
        transition.skipTransition();
        clearTransition();
      }
      finishWaiting?.();
      return settlingOffset;
    },
  };
}

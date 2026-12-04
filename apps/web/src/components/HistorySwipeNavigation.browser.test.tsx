import {
  EMPTY_ENVIRONMENT_THREAD_STATE,
  type EnvironmentThreadState,
} from "@t3tools/client-runtime/state/threads";
import { EnvironmentId, ThreadId, type TrackpadScrollPhase } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadStateAtom } from "../state/threads";
import { render, stubGlobal } from "../../test/render";
import { HistorySwipeNavigation } from "./HistorySwipeNavigation";
import {
  captureCurrentPaneSnapshot,
  clearHistorySwipeSnapshots,
  prewarmBackHistoryBackdrop,
  startHistorySwipeMotion,
} from "./historySwipeTransition";

const navigateHistory = vi.hoisted(() => vi.fn());
vi.mock("../navigationHistory", () => ({ canNavigateHistory: () => true, navigateHistory }));

function swipe(target: Element, deltaX: number) {
  for (const delta of [deltaX, 0]) {
    target.dispatchEvent(new WheelEvent("wheel", { deltaX: delta, bubbles: true, composed: true }));
  }
}

describe("HistorySwipeNavigation", () => {
  it.each([
    ["scrolling left inside a shadow-root scroller keeps the thread", "shadow", 100, -130, false],
    ["scrolling right inside a shadow-root scroller keeps the thread", "shadow", 100, 130, false],
    [
      "scrolling after a shadow scroller remount keeps the thread",
      "shadow-remount",
      100,
      130,
      false,
    ],
    ["scrolling left inside a scroller keeps the thread", "light", 100, -130, false],
    ["scrolling at a shadow-root scroller's left edge keeps the thread", "shadow", 0, -130, false],
    [
      "scrolling at a shadow-root scroller's right edge keeps the thread",
      "shadow",
      800,
      130,
      false,
    ],
    ["scrolling at a scroller's left edge keeps the thread", "light", 0, -130, false],
    ["scrolling at a scroller's right edge keeps the thread", "light", 800, 130, false],
    ["scrolling over a preview panel keeps the thread", "preview-panel", 0, -130, false],
    ["scrolling over a desktop preview keeps the thread", "preview-viewport", 0, 130, false],
    ["scrolling over a streamed preview keeps the thread", "server-browser", 0, -130, false],
    ["swiping back over a panel without overflow navigates", "none", 0, -130, true],
    ["swiping over a confirmation keeps the thread", "alert-dialog", 0, -130, false],
    ["a swipe that started in a closed dialog keeps the thread", "closed-dialog", 0, -130, false],
    ["swiping back over an open alert dialog keeps the thread", "alertdialog", 0, -130, false],
  ] as const)("%s", async (_name, scroller, scrollLeft, deltaX, navigates) => {
    navigateHistory.mockReset();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    await using screen = await render(<HistorySwipeNavigation />);
    const panel = screen.container.appendChild(document.createElement("div"));
    const root = scroller.startsWith("shadow") ? panel.attachShadow({ mode: "open" }) : panel;
    const viewport = root.appendChild(document.createElement("div"));
    const noOverflow = !scroller.startsWith("shadow") && scroller !== "light";
    if (scroller === "preview-panel") panel.setAttribute("data-preview-panel-mode", "inline");
    if (scroller === "preview-viewport") panel.setAttribute("data-preview-viewport", "tab");
    if (scroller === "server-browser") panel.setAttribute("data-server-browser-surface", "tab");
    if (scroller === "alertdialog") panel.setAttribute("role", "alertdialog");
    viewport.style.cssText = `width: 200px; overflow-x: ${noOverflow ? "visible" : "auto"}`;
    const content = viewport.appendChild(document.createElement("div"));
    content.style.cssText = `height: 20px; width: ${noOverflow ? 100 : 1000}px`;
    viewport.scrollLeft = scrollLeft;

    if (scroller === "alert-dialog") panel.setAttribute("role", "alertdialog");

    if (scroller === "closed-dialog") {
      panel.setAttribute("role", "dialog");
      content.dispatchEvent(new WheelEvent("wheel", { deltaX: -1, bubbles: true, composed: true }));
      panel.remove();
      screen.container.appendChild(viewport);
    }

    if (scroller === "shadow-remount") {
      content.dispatchEvent(new WheelEvent("wheel", { deltaX: 1, bubbles: true, composed: true }));
      const replacement = viewport.cloneNode(true) as HTMLDivElement;
      viewport.replaceWith(replacement);
      replacement.scrollLeft = scrollLeft;
      swipe(replacement, deltaX);
    } else {
      swipe(content, deltaX);
    }

    expect(navigateHistory).toHaveBeenCalledTimes(navigates ? 1 : 0);
  });

  it.each([
    ["end", "back", -130, "wheel first", true],
    ["end", "forward", 130, "wheel first", true],
    ["end", "forward", 130, "release first", true],
    ["end", "back", -130, "next from edge", false],
    ["end", "back", -130, "next reaches edge", false],
    ["end", "back", -130, "shift held", false],
    ["end", "back", -130, "shift pressed during swipe", false],
    ["end", "back", -80, "wheel first", false],
    ["cancel", "back", -130, "wheel first", false],
  ] as const)(
    "uses native %s for a %s swipe of %s px with %s",
    async (phase, direction, deltaX, order, commit) => {
      navigateHistory.mockReset();
      const listeners = new Set<(phase: TrackpadScrollPhase) => void>();
      const scrollEnds = new Set<() => void>();
      using _bridge = stubGlobal("desktopBridge", {
        onTrackpadScrollBegin: () => () => {},
        onTrackpadScrollEnd: (listener: () => void) => {
          scrollEnds.add(listener);
          return () => scrollEnds.delete(listener);
        },
        onTrackpadScrollPhase: (listener: (phase: TrackpadScrollPhase) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      });
      using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
      await using screen = await render(<HistorySwipeNavigation />);
      const content = screen.container.appendChild(document.createElement("div"));
      const sendPhase = (phase: TrackpadScrollPhase) =>
        listeners.forEach((listener) => listener(phase));
      const nextFromScroller = order === "next from edge" || order === "next reaches edge";
      if (nextFromScroller) {
        content.style.cssText = "width: 100px; overflow-x: auto";
        const child = content.appendChild(document.createElement("div"));
        child.style.cssText = "width: 400px; height: 20px";
        content.scrollLeft = order === "next reaches edge" ? 100 : 0;
      }
      const firstWheel = new WheelEvent("wheel", {
        deltaX: deltaX * 0.2,
        bubbles: true,
        shiftKey: order === "shift held",
      });
      const at = 1_000_000;
      using _now = vi.spyOn(Date, "now").mockReturnValue(at);
      using _performance = vi.spyOn(performance, "now").mockReturnValue(firstWheel.timeStamp);

      // Chromium's first wheel can arrive before IPC, and the last wheel can arrive after it.
      if (nextFromScroller) {
        sendPhase({ kind: "begin", at: at - 100 });
        sendPhase({ kind: "cancel", at: at - 10 });
      }
      if (order !== "release first") content.dispatchEvent(firstWheel);
      if (nextFromScroller) content.scrollLeft = 0;
      sendPhase({ kind: "begin", at });
      if (order === "wheel first" || order === "shift pressed during swipe") {
        content.dispatchEvent(
          new WheelEvent("wheel", {
            deltaX: deltaX * 0.2,
            bubbles: true,
            shiftKey: order === "shift pressed during swipe",
          }),
        );
      }
      scrollEnds.forEach((listener) => listener());
      expect(navigateHistory).not.toHaveBeenCalled();
      sendPhase(
        phase === "end"
          ? {
              kind: phase,
              at: at + 1,
              deltaX,
              travelX: Math.abs(deltaX),
              travelY: 0,
            }
          : { kind: phase, at: at + 1 },
      );
      if (order === "release first") {
        expect(navigateHistory).not.toHaveBeenCalled();
        content.dispatchEvent(firstWheel);
      }
      expect(navigateHistory.mock.calls).toEqual(commit ? [[direction]] : []);

      swipe(content, deltaX * 2);
      scrollEnds.forEach((listener) => listener());
      expect(navigateHistory).toHaveBeenCalledTimes(commit ? 1 : 0);
    },
  );

  it("a horizontal mouse wheel tick off macOS keeps the thread", async () => {
    navigateHistory.mockReset();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    await using screen = await render(<HistorySwipeNavigation />);
    const content = screen.container.appendChild(document.createElement("div"));
    content.style.cssText = "height: 20px; width: 100px";

    swipe(content, -120);

    expect(navigateHistory).not.toHaveBeenCalled();
  });

  it.each([
    ["Shift-scroll keeps the thread", [[-130, true]]],
    [
      "pressing Shift during a swipe cancels navigation",
      [
        [-130, false],
        [-1, true],
      ],
    ],
    [
      "releasing Shift during a scroll keeps the thread",
      [
        [-1, true],
        [-130, false],
      ],
    ],
  ] as const)("%s", async (_name, events) => {
    navigateHistory.mockReset();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    await using screen = await render(<HistorySwipeNavigation />);
    for (const [deltaX, shiftKey] of [...events, [0, false] as const]) {
      screen.container.dispatchEvent(new WheelEvent("wheel", { deltaX, shiftKey, bubbles: true }));
    }
    expect(navigateHistory).not.toHaveBeenCalled();
  });

  // A vertical scroll 15° off vertical.
  const drift = Array.from({ length: 30 }, () => [-4, 15] as const);
  it.each([
    [
      "a vertical scroll that starts slightly diagonally keeps the thread",
      [[-5, 3], ...drift],
      false,
    ],
    [
      "a swipe that leans diagonally for two events navigates",
      [
        [-5, 3],
        [-2, 2],
        [-150, 0],
      ],
      true,
    ],
    ["a single diagonal event past the trigger keeps the thread", [[-130, 100]], false],
  ] as const)("%s", async (_name, events, navigates) => {
    navigateHistory.mockReset();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    await using screen = await render(<HistorySwipeNavigation />);
    const panel = screen.container.appendChild(document.createElement("div"));
    for (const [deltaX, deltaY] of [...events, [0, 0] as const]) {
      panel.dispatchEvent(
        new WheelEvent("wheel", { deltaX, deltaY, bubbles: true, composed: true }),
      );
    }

    expect(navigateHistory).toHaveBeenCalledTimes(navigates ? 1 : 0);
  });

  it("warms the adjacent server thread during a swipe and releases immediately on cancel", async () => {
    navigateHistory.mockReset();
    const envId = EnvironmentId.make("env-1");
    const prevThreadId = ThreadId.make("thread-prev");
    const prevEntry = {
      key: "prev",
      index: 0,
      sameDocument: true,
      url: `http://localhost/#/${envId}/${prevThreadId}`,
    };
    const currentEntry = {
      key: "current",
      index: 1,
      sameDocument: true,
      url: `http://localhost/#/${envId}/thread-current`,
    };
    const entries = [prevEntry, currentEntry];
    using _navigation = stubGlobal("navigation", {
      currentEntry,
      entries: () => entries,
      canGoBack: true,
      canGoForward: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const release = vi.fn();
    using mountSpy = vi.spyOn(appAtomRegistry, "mount").mockReturnValue(release);

    await using screen = await render(<HistorySwipeNavigation />);
    using _match = vi
      .spyOn(screen.router!, "matchRoutes")
      .mockReturnValue([{ params: { environmentId: envId, threadId: prevThreadId } }] as never);

    const panel = screen.container.appendChild(document.createElement("div"));
    panel.dispatchEvent(new WheelEvent("wheel", { deltaX: -40, bubbles: true, composed: true }));

    expect(mountSpy).toHaveBeenCalledTimes(1);
    expect(mountSpy).toHaveBeenCalledWith(environmentThreadStateAtom(envId, prevThreadId));
    expect(release).not.toHaveBeenCalled();

    panel.dispatchEvent(new WheelEvent("wheel", { deltaX: 0, bubbles: true, composed: true }));
    expect(release).toHaveBeenCalledTimes(1);
    expect(navigateHistory).not.toHaveBeenCalled();
  });

  it("waits for a cold thread snapshot before capturing the swipe view transition", async () => {
    const envId = EnvironmentId.make("env-1");
    const prevThreadId = ThreadId.make("thread-prev");
    const prevEntry = {
      key: "prev",
      index: 0,
      sameDocument: true,
      url: `http://localhost/#/${envId}/${prevThreadId}`,
    };
    const currentEntry = {
      key: "current",
      index: 1,
      sameDocument: true,
      url: `http://localhost/#/${envId}/thread-current`,
    };
    const nav = {
      currentEntry,
      entries: () => [prevEntry, currentEntry],
      canGoBack: true,
      canGoForward: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    using _navigation = stubGlobal("navigation", nav);

    await using screen = await render(<div />);
    const router = screen.router!;
    using _match = vi
      .spyOn(router, "matchRoutes")
      .mockReturnValue([{ params: { environmentId: envId, threadId: prevThreadId } }] as never);

    const pane = document.createElement("main");
    pane.dataset.slot = "sidebar-inset";
    const content = document.createElement("div");
    content.dataset.historySwipeContent = "";
    const loader = document.createElement("div");
    loader.dataset.timelineLoading = "true";
    content.appendChild(loader);
    pane.appendChild(content);
    screen.container.appendChild(pane);

    const skipTransition = vi.fn();
    let updateSettled = false;
    (
      pane as HTMLElement & {
        startViewTransition?: (update: () => Promise<void> | void) => ViewTransition;
      }
    ).startViewTransition = (update) => {
      const finished = Promise.resolve(update()).then(() => {
        updateSettled = true;
      });
      return {
        finished,
        ready: Promise.resolve(),
        updateCallbackDone: finished,
        skipTransition,
      } as unknown as ViewTransition;
    };

    const targetAtom = environmentThreadStateAtom(envId, prevThreadId);
    let currentState: AsyncResult.AsyncResult<EnvironmentThreadState, unknown> =
      AsyncResult.success(EMPTY_ENVIRONMENT_THREAD_STATE);
    const subscribers = new Set<
      (value: AsyncResult.AsyncResult<EnvironmentThreadState, unknown>) => void
    >();
    using _get = vi
      .spyOn(appAtomRegistry, "get")
      .mockImplementation((atom) =>
        atom === targetAtom ? (currentState as never) : (undefined as never),
      );
    using _subscribe = vi
      .spyOn(appAtomRegistry, "subscribe")
      .mockImplementation((atom, listener) => {
        if (atom !== targetAtom) return () => {};
        const typed = listener as (
          value: AsyncResult.AsyncResult<EnvironmentThreadState, unknown>,
        ) => void;
        subscribers.add(typed);
        return () => {
          subscribers.delete(typed);
        };
      });

    let emitRendered: (() => void) | undefined;
    using _routerSub = vi.spyOn(router, "subscribe").mockImplementation((event, listener) => {
      if (event === "onRendered") emitRendered = () => listener({} as never);
      return () => {
        emitRendered = undefined;
      };
    });

    const motion = startHistorySwipeMotion(router, "back", 120, 0);
    expect(motion).not.toBeNull();

    const commitPromise = motion!.commit(() => {
      nav.currentEntry = prevEntry;
      emitRendered?.();
    });

    await Promise.resolve();
    expect(updateSettled).toBe(false);
    expect(skipTransition).not.toHaveBeenCalled();

    loader.remove();
    currentState = AsyncResult.success({
      ...EMPTY_ENVIRONMENT_THREAD_STATE,
      status: "live",
      data: Option.none(),
    });
    subscribers.forEach((listener) => listener(currentState));

    await commitPromise;
    expect(updateSettled).toBe(true);
    expect(skipTransition).not.toHaveBeenCalled();
  });

  it("skips the swipe view transition promptly if a cold thread misses the render budget", async () => {
    const envId = EnvironmentId.make("env-1");
    const prevThreadId = ThreadId.make("thread-prev");
    const prevEntry = {
      key: "prev",
      index: 0,
      sameDocument: true,
      url: `http://localhost/#/${envId}/${prevThreadId}`,
    };
    const currentEntry = {
      key: "current",
      index: 1,
      sameDocument: true,
      url: `http://localhost/#/${envId}/thread-current`,
    };
    const nav = {
      currentEntry,
      entries: () => [prevEntry, currentEntry],
      canGoBack: true,
      canGoForward: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    using _navigation = stubGlobal("navigation", nav);

    await using screen = await render(<div />);
    const router = screen.router!;
    using _match = vi
      .spyOn(router, "matchRoutes")
      .mockReturnValue([{ params: { environmentId: envId, threadId: prevThreadId } }] as never);

    const pane = document.createElement("main");
    pane.dataset.slot = "sidebar-inset";
    const content = document.createElement("div");
    content.dataset.historySwipeContent = "";
    const loader = document.createElement("div");
    loader.dataset.timelineLoading = "true";
    content.appendChild(loader);
    pane.appendChild(content);
    screen.container.appendChild(pane);

    const skipTransition = vi.fn();
    (
      pane as HTMLElement & {
        startViewTransition?: (update: () => Promise<void> | void) => ViewTransition;
      }
    ).startViewTransition = (update) => {
      const finished = Promise.resolve(update());
      return {
        finished,
        ready: Promise.resolve(),
        updateCallbackDone: finished,
        skipTransition,
      } as unknown as ViewTransition;
    };

    const targetAtom = environmentThreadStateAtom(envId, prevThreadId);
    const loadingState: AsyncResult.AsyncResult<EnvironmentThreadState, unknown> =
      AsyncResult.success(EMPTY_ENVIRONMENT_THREAD_STATE);
    using _get = vi
      .spyOn(appAtomRegistry, "get")
      .mockImplementation((atom) =>
        atom === targetAtom ? (loadingState as never) : (undefined as never),
      );
    using _subscribe = vi.spyOn(appAtomRegistry, "subscribe").mockReturnValue(() => {});

    let emitRendered: (() => void) | undefined;
    using _routerSub = vi.spyOn(router, "subscribe").mockImplementation((event, listener) => {
      if (event === "onRendered") emitRendered = () => listener({} as never);
      return () => {
        emitRendered = undefined;
      };
    });

    const motion = startHistorySwipeMotion(router, "back", 120, 0);
    expect(motion).not.toBeNull();

    await motion!.commit(() => {
      nav.currentEntry = prevEntry;
      emitRendered?.();
    });

    expect(skipTransition).toHaveBeenCalledTimes(1);
  });

  it("shows a cached pane snapshot behind the current chat during a swipe and cleans up on cancel", async () => {
    clearHistorySwipeSnapshots();
    const envId = EnvironmentId.make("env-1");
    const prevThreadId = ThreadId.make("thread-prev");
    const prevPath = `/${envId}/${prevThreadId}`;
    const currentPath = `/${envId}/thread-current`;
    const prevEntry = {
      key: "prev",
      index: 0,
      sameDocument: true,
      url: `http://localhost/#${prevPath}`,
    };
    const currentEntry = {
      key: "current",
      index: 1,
      sameDocument: true,
      url: `http://localhost/#${currentPath}`,
    };
    const nav = {
      currentEntry,
      entries: () => [prevEntry, currentEntry],
      canGoBack: true,
      canGoForward: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    using _navigation = stubGlobal("navigation", nav);
    const captureWindowRect = vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    using _bridge = stubGlobal("desktopBridge", { captureWindowRect });

    await using screen = await render(<div />);
    const router = screen.router!;
    const pane = document.createElement("main");
    pane.dataset.slot = "sidebar-inset";
    pane.style.cssText = "position: relative; width: 400px; height: 300px; overflow: hidden;";
    const content = document.createElement("div");
    content.dataset.historySwipeContent = "";
    content.style.cssText = "width: 400px; height: 300px;";
    pane.appendChild(content);
    screen.container.appendChild(pane);
    (
      pane as HTMLElement & {
        startViewTransition?: (update: () => Promise<void> | void) => ViewTransition;
      }
    ).startViewTransition = (update) => {
      const finished = Promise.resolve(update());
      return {
        finished,
        ready: Promise.resolve(),
        updateCallbackDone: finished,
        skipTransition: vi.fn(),
      } as unknown as ViewTransition;
    };

    let activePath = prevPath;
    using _state = vi
      .spyOn(router, "state", "get")
      .mockImplementation(() => ({ location: { pathname: activePath } }) as never);
    using _match = vi.spyOn(router, "matchRoutes").mockImplementation((pathname) => {
      const path = typeof pathname === "string" ? pathname : pathname.pathname;
      const parts = path.split("/").filter(Boolean);
      return [{ params: { environmentId: parts[0], threadId: parts[1] } }] as never;
    });

    await captureCurrentPaneSnapshot(router);
    expect(captureWindowRect).toHaveBeenCalledTimes(1);

    activePath = currentPath;
    const motion = startHistorySwipeMotion(router, "back", 120, 0);
    expect(motion).not.toBeNull();

    const backdrop = pane.querySelector<HTMLElement>("[data-history-swipe-backdrop]");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.querySelector("img")?.getAttribute("src")).toMatch(/^blob:/);
    expect(content.dataset.historySwipeDragging).toBe("back");

    await motion!.cancel();
    expect(pane.querySelector("[data-history-swipe-backdrop]")).toBeNull();
    expect(content.dataset.historySwipeDragging).toBeUndefined();
    clearHistorySwipeSnapshots();
  });

  it("commits a cached swipe on the compositor without blocking on startViewTransition", async () => {
    clearHistorySwipeSnapshots();
    const envId = EnvironmentId.make("env-1");
    const prevThreadId = ThreadId.make("thread-prev");
    const prevPath = `/${envId}/${prevThreadId}`;
    const currentPath = `/${envId}/thread-current`;
    const prevEntry = {
      key: "prev",
      index: 0,
      sameDocument: true,
      url: `http://localhost/#${prevPath}`,
    };
    const currentEntry = {
      key: "current",
      index: 1,
      sameDocument: true,
      url: `http://localhost/#${currentPath}`,
    };
    const nav = {
      currentEntry,
      entries: () => [prevEntry, currentEntry],
      canGoBack: true,
      canGoForward: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    using _navigation = stubGlobal("navigation", nav);
    const captureWindowRect = vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    using _bridge = stubGlobal("desktopBridge", { captureWindowRect });

    await using screen = await render(<div />);
    const router = screen.router!;
    const pane = document.createElement("main");
    pane.dataset.slot = "sidebar-inset";
    pane.style.cssText = "position: relative; width: 400px; height: 300px; overflow: hidden;";
    const content = document.createElement("div");
    content.dataset.historySwipeContent = "";
    content.style.cssText = "width: 400px; height: 300px;";
    pane.appendChild(content);
    screen.container.appendChild(pane);

    const startViewTransition = vi.fn();
    (
      pane as HTMLElement & {
        startViewTransition?: (update: () => Promise<void> | void) => ViewTransition;
      }
    ).startViewTransition = startViewTransition;

    let activePath = prevPath;
    using _state = vi
      .spyOn(router, "state", "get")
      .mockImplementation(() => ({ location: { pathname: activePath } }) as never);
    using _match = vi.spyOn(router, "matchRoutes").mockImplementation((pathname) => {
      const path = typeof pathname === "string" ? pathname : pathname.pathname;
      const parts = path.split("/").filter(Boolean);
      return [{ params: { environmentId: parts[0], threadId: parts[1] } }] as never;
    });

    let emitRendered: (() => void) | undefined;
    using _routerSub = vi.spyOn(router, "subscribe").mockImplementation((event, listener) => {
      if (event === "onRendered") emitRendered = () => listener({} as never);
      return () => {
        emitRendered = undefined;
      };
    });

    await captureCurrentPaneSnapshot(router);
    activePath = currentPath;
    prewarmBackHistoryBackdrop(router);

    const motion = startHistorySwipeMotion(router, "back", 120, 0);
    expect(motion).not.toBeNull();

    const navigated = vi.fn(() => {
      nav.currentEntry = prevEntry;
      emitRendered?.();
    });
    await motion!.commit(navigated);

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(navigated).toHaveBeenCalledTimes(1);
    expect(pane.querySelector("[data-history-swipe-backdrop]")).toBeNull();
    clearHistorySwipeSnapshots();
  });
});

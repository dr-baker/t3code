import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { expect, it, vi } from "vite-plus/test";

import { useThreadScrollControls } from "./use-thread-scroll-controls";

vi.mock("react-native", () => ({
  AccessibilityInfo: {
    addEventListener: () => ({ remove: () => {} }),
    isScreenReaderEnabled: async () => false,
  },
}));

const atOffset = (y: number) =>
  ({ nativeEvent: { contentOffset: { y } } }) as NativeSyntheticEvent<NativeScrollEvent>;

it("hides during a user drag and coast, and restores on settling or when disabled", async () => {
  vi.useFakeTimers();
  using _timers = { [Symbol.dispose]: () => vi.useRealTimers() };
  const root = createRoot(document.createElement("div"));
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  let result!: ReturnType<typeof useThreadScrollControls>;
  function Probe({ enabled }: { readonly enabled: boolean }) {
    const controls = useThreadScrollControls(true, enabled);
    useLayoutEffect(() => {
      result = controls;
    }, [controls]);
    return null;
  }

  await act(async () => root.render(<Probe enabled />));
  await act(async () => result.handlers?.onScroll(atOffset(100)));
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(100));
    result.handlers?.onScroll(atOffset(103));
  });
  expect(result.hidden).toBe(false);
  await act(async () => result.handlers?.onScroll(atOffset(125)));
  expect(result.hidden).toBe(true);
  await act(async () => result.handlers?.onScrollEndDrag());
  await act(async () => {
    vi.advanceTimersByTime(60);
    result.handlers?.onScroll(atOffset(150));
    vi.advanceTimersByTime(60);
  });
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(150));
    result.handlers?.onScrollEndDrag();
    result.handlers?.onMomentumScrollBegin();
    result.handlers?.onScroll(atOffset(125));
    vi.advanceTimersByTime(500);
  });
  expect(result.hidden).toBe(true);
  await act(async () => result.handlers?.onMomentumScrollEnd());
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(150));
    result.handlers?.onScroll(atOffset(125));
  });
  expect(result.hidden).toBe(true);
  await act(async () => root.render(<Probe enabled={false} />));
  expect(result.hidden).toBe(false);
  await act(async () => root.render(<Probe enabled />));
  await act(async () => result.handlers?.onScroll(atOffset(100)));
  expect(result.hidden).toBe(false);
});

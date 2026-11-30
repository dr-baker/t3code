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
  ({
    nativeEvent: {
      contentOffset: { y },
      contentInset: { top: 100, bottom: 80 },
      contentSize: { height: 1200 },
      layoutMeasurement: { height: 800 },
    },
  }) as NativeSyntheticEvent<NativeScrollEvent>;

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

  await act(async () => result.handlers?.onScrollBeginDrag(atOffset(100)));
  await act(async () => result.handlers?.onScroll(atOffset(69)));
  expect(result.hidden).toBe(false);
  await act(async () => result.handlers?.onScroll(atOffset(160)));
  expect(result.hidden).toBe(false);
  await act(async () => result.handlers?.onScroll(atOffset(100)));
  expect(result.hidden).toBe(true);
  await act(async () => result.handlers?.onScroll(atOffset(110)));
  expect(result.hidden).toBe(true);
  await act(async () => result.handlers?.onScroll(atOffset(120)));
  expect(result.hidden).toBe(false);
  await act(async () => result.handlers?.onScroll(atOffset(70)));
  expect(result.hidden).toBe(true);
  await act(async () => result.handlers?.onScrollEndDrag());
  await act(async () => {
    vi.advanceTimersByTime(100);
    result.handlers?.onScroll(atOffset(150));
  });
  expect(result.hidden).toBe(true);
  await act(async () => vi.runOnlyPendingTimers());
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(-100));
    result.handlers?.onScroll(atOffset(-175));
  });
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(150));
    result.handlers?.onScrollEndDrag();
    result.handlers?.onMomentumScrollBegin();
    result.handlers?.onScroll(atOffset(100));
    vi.advanceTimersByTime(500);
  });
  expect(result.hidden).toBe(true);
  await act(async () => result.handlers?.onMomentumScrollEnd());
  expect(result.hidden).toBe(true);
  await act(async () => vi.runOnlyPendingTimers());
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(150));
    result.handlers?.onScroll(atOffset(100));
  });
  expect(result.hidden).toBe(true);
  await act(async () => result.reveal());
  expect(result.hidden).toBe(false);

  await act(async () => {
    result.handlers?.onScrollBeginDrag(atOffset(150));
    result.handlers?.onScroll(atOffset(100));
  });
  expect(result.hidden).toBe(true);
  await act(async () => root.render(<Probe enabled={false} />));
  expect(result.hidden).toBe(false);
  await act(async () => root.render(<Probe enabled />));
  await act(async () => result.handlers?.onScroll(atOffset(100)));
  expect(result.hidden).toBe(false);
});

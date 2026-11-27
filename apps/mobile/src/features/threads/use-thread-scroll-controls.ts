import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

const MIN_SCROLL_DISTANCE = 8;
const MOMENTUM_START_WAIT_MS = 100;

function useRequiresVisibleControls(available: boolean) {
  const [required, setRequired] = useState(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the initial native screen-reader preference and subscribes to changes
  useEffect(() => {
    if (!available) return;
    let receivedChange = false;
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", (enabled) => {
      receivedChange = true;
      setRequired(enabled);
    });
    void AccessibilityInfo.isScreenReaderEnabled().then(
      (enabled) => {
        if (!receivedChange) setRequired(enabled);
      },
      () => undefined,
    );
    return () => {
      receivedChange = true;
      subscription.remove();
    };
  }, [available]);
  return required;
}

export function useThreadScrollControls(available: boolean, eligible: boolean) {
  const requiresVisibleControls = useRequiresVisibleControls(available);
  const enabled = available && eligible && !requiresVisibleControls;
  const [hidden, setHidden] = useState(false);
  if (!enabled && hidden) setHidden(false);
  const gesture = useRef({
    phase: "idle" as "idle" | "drag" | "released" | "coasting",
    origin: 0,
    moved: false,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the native gesture and its timer when the feed stops accepting scroll gestures
  useLayoutEffect(() => {
    if (!enabled) return;
    const state = gesture.current;
    return () => {
      clearTimeout(state.timer);
      state.phase = "idle";
      state.moved = false;
    };
  }, [enabled]);

  const finishScroll = () => {
    const state = gesture.current;
    clearTimeout(state.timer);
    state.phase = "idle";
    state.moved = false;
    setHidden(false);
  };
  const onScrollBeginDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const state = gesture.current;
    clearTimeout(state.timer);
    state.phase = "drag";
    state.origin = event.nativeEvent.contentOffset.y;
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const state = gesture.current;
    if (
      (state.phase === "drag" || state.phase === "coasting") &&
      !state.moved &&
      Math.abs(event.nativeEvent.contentOffset.y - state.origin) >= MIN_SCROLL_DISTANCE
    ) {
      state.moved = true;
      setHidden(true);
    }
  };
  const onScrollEndDrag = () => {
    const state = gesture.current;
    state.phase = "released";
    state.timer = setTimeout(finishScroll, MOMENTUM_START_WAIT_MS);
  };
  const onMomentumScrollBegin = () => {
    const state = gesture.current;
    if (state.phase !== "released") return;
    clearTimeout(state.timer);
    state.phase = "coasting";
  };
  const onMomentumScrollEnd = () => {
    if (gesture.current.phase === "coasting") finishScroll();
  };
  return {
    hidden: enabled && hidden,
    handlers: enabled
      ? { onScrollBeginDrag, onScroll, onScrollEndDrag, onMomentumScrollBegin, onMomentumScrollEnd }
      : undefined,
  };
}

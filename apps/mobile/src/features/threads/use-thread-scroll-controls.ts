import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

export const SCROLL_CHROME_MOTION = {
  minimizeDistance: 28,
  revealDistance: 18,
  endClearance: 12,
  hideDurationMs: 360,
  revealDurationMs: 320,
  dampingRatio: 0.92,
  opacityRamp: 1.35,
  bottomTranslateY: 56,
  bottomMinScale: 0.86,
  floatTranslateY: 20,
  floatMinScale: 0.9,
} as const;

function feedScrollPosition(event: NativeSyntheticEvent<NativeScrollEvent>) {
  const { contentInset, contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  const min = -contentInset.top;
  const max = Math.max(min, contentSize.height + contentInset.bottom - layoutMeasurement.height);
  return {
    offset: Math.min(max, Math.max(min, contentOffset.y)),
    nearEnd: contentOffset.y >= max - SCROLL_CHROME_MOTION.endClearance,
  };
}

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
    turningOffset: 0,
    hidden: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resets gesture tracking when the feed stops accepting scroll gestures
  useLayoutEffect(() => {
    if (!enabled) return;
    const state = gesture.current;
    return () => {
      state.phase = "idle";
      state.hidden = false;
    };
  }, [enabled]);

  const reveal = () => {
    const state = gesture.current;
    state.phase = "idle";
    state.hidden = false;
    setHidden(false);
  };
  const onScrollBeginDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const state = gesture.current;
    state.phase = "drag";
    state.turningOffset = feedScrollPosition(event).offset;
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const state = gesture.current;
    const { offset, nearEnd } = feedScrollPosition(event);
    if (state.phase !== "drag" && state.phase !== "coasting") {
      if (state.hidden && nearEnd) reveal();
      return;
    }
    if (state.hidden) {
      state.turningOffset = Math.min(state.turningOffset, offset);
      if (nearEnd || offset - state.turningOffset >= SCROLL_CHROME_MOTION.revealDistance) {
        state.hidden = false;
        state.turningOffset = offset;
        setHidden(false);
      }
      return;
    }
    state.turningOffset = Math.max(state.turningOffset, offset);
    if (!nearEnd && state.turningOffset - offset >= SCROLL_CHROME_MOTION.minimizeDistance) {
      state.hidden = true;
      state.turningOffset = offset;
      setHidden(true);
    }
  };
  const onScrollEndDrag = () => {
    const state = gesture.current;
    if (state.phase !== "drag") return;
    state.phase = "released";
  };
  const onMomentumScrollBegin = () => {
    const state = gesture.current;
    if (state.phase !== "released") return;
    state.phase = "coasting";
  };
  const onMomentumScrollEnd = () => {
    const state = gesture.current;
    if (state.phase !== "coasting") return;
    state.phase = "idle";
  };
  return {
    hidden: enabled && hidden,
    reveal,
    handlers: enabled
      ? { onScrollBeginDrag, onScroll, onScrollEndDrag, onMomentumScrollBegin, onMomentumScrollEnd }
      : undefined,
  };
}

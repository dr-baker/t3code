import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

const MINIMIZE_DISTANCE = 40;
const REVEAL_DISTANCE = 18;
const END_CLEARANCE = 12;
const READ_PAUSE_MS = 320;

function feedScrollPosition(event: NativeSyntheticEvent<NativeScrollEvent>) {
  const { contentInset, contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  const min = -contentInset.top;
  const max = Math.max(min, contentSize.height + contentInset.bottom - layoutMeasurement.height);
  return {
    offset: Math.min(max, Math.max(min, contentOffset.y)),
    nearEnd: contentOffset.y >= max - END_CLEARANCE,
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
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the native gesture and its timer when the feed stops accepting scroll gestures
  useLayoutEffect(() => {
    if (!enabled) return;
    const state = gesture.current;
    return () => {
      clearTimeout(state.timer);
      state.phase = "idle";
      state.hidden = false;
    };
  }, [enabled]);

  const reveal = () => {
    const state = gesture.current;
    clearTimeout(state.timer);
    state.phase = "idle";
    state.hidden = false;
    setHidden(false);
  };
  const onScrollBeginDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const state = gesture.current;
    clearTimeout(state.timer);
    state.phase = "drag";
    state.turningOffset = feedScrollPosition(event).offset;
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const state = gesture.current;
    if (state.phase !== "drag" && state.phase !== "coasting") return;
    const { offset, nearEnd } = feedScrollPosition(event);
    if (state.hidden) {
      state.turningOffset = Math.min(state.turningOffset, offset);
      if (nearEnd || offset - state.turningOffset >= REVEAL_DISTANCE) {
        state.hidden = false;
        state.turningOffset = offset;
        setHidden(false);
      }
      return;
    }
    state.turningOffset = Math.max(state.turningOffset, offset);
    if (!nearEnd && state.turningOffset - offset >= MINIMIZE_DISTANCE) {
      state.hidden = true;
      state.turningOffset = offset;
      setHidden(true);
    }
  };
  const onScrollEndDrag = () => {
    const state = gesture.current;
    if (state.phase !== "drag") return;
    state.phase = "released";
    state.timer = setTimeout(reveal, READ_PAUSE_MS);
  };
  const onMomentumScrollBegin = () => {
    const state = gesture.current;
    if (state.phase !== "released") return;
    clearTimeout(state.timer);
    state.phase = "coasting";
  };
  const onMomentumScrollEnd = () => {
    const state = gesture.current;
    if (state.phase !== "coasting") return;
    state.phase = "idle";
    state.timer = setTimeout(reveal, READ_PAUSE_MS);
  };
  return {
    hidden: enabled && hidden,
    reveal,
    handlers: enabled
      ? { onScrollBeginDrag, onScroll, onScrollEndDrag, onMomentumScrollBegin, onMomentumScrollEnd }
      : undefined,
  };
}

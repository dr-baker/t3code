import type { SubagentPillSegment } from "@t3tools/client-runtime/state/thread-subagents";
import { GlassContainer, GlassView } from "expo-glass-effect";
import { useGT } from "gt-react-native";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { ControlPill } from "../../components/ui/ControlPill";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";
import { BrowserPreviewButton } from "../browser/browser-preview-button";
import { DevicePreviewButton } from "../devices/device-preview-button";
import type { FloatingStatusAction, FloatingWorkingStatus } from "./floating-working-status";
import { SCROLL_CHROME_MOTION } from "./use-thread-scroll-controls";
import { ShimmeringWorkContent } from "./thread-work-log";

const CONTROL_GAP = 8;
const COMPOSER_CAPSULE_INSET = 6;
const GLASS_MERGE_SPACING = 12;
const CONTROL_ENTERING = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
const CONTROL_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);
const CONTROL_TIMING = {
  duration: 240,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.System,
} as const;
const SCROLL_ARROW_SPRING = {
  duration: SCROLL_CHROME_MOTION.revealDurationMs,
  dampingRatio: SCROLL_CHROME_MOTION.dampingRatio,
  clamp: { min: 0, max: 1 },
  reduceMotion: ReduceMotion.System,
} as const;
const CONTROL_GROUP_GAP = 16;
const SCROLL_ARROW_SIZE = Platform.OS === "android" ? 48 : 44;
const SCROLL_ARROW_DIVIDER_WIDTH = 1;
const STANDALONE_ARROW_TRAVEL = 16;
const STANDALONE_ARROW_MIN_SCALE = 0.84;
const SCROLL_ARROW_SLOT_MIN_SCALE = 0.72;
const LABEL_ENTERING = FadeIn.duration(160).delay(80).reduceMotion(ReduceMotion.System);
const LABEL_EXITING = FadeOut.duration(100).reduceMotion(ReduceMotion.System);

// Expo reapplies glass after layout or reattachment, restoring material UIKit can lose behind visible labels.
const UniwindGlassView = withUniwind(GlassView, {
  style: { fromClassName: "className" },
});
const UniwindGlassContainer = withUniwind(GlassContainer, {
  style: { fromClassName: "className" },
});
const AnimatedGlassView = Animated.createAnimatedComponent(UniwindGlassView);

// Segment widths feed back into labelWidth; ignore sub-point changes to avoid rounding-driven ellipsis loops.
function settleWidth(next: number) {
  return (current: number) => (Math.abs(current - next) < 1 ? current : next);
}

const CONTROL_OVERLAY_OFFSET = SCROLL_ARROW_SIZE + CONTROL_GAP - COMPOSER_CAPSULE_INSET;
export const FLOATING_WORKING_CONTROL_COVERAGE = CONTROL_OVERLAY_OFFSET + CONTROL_GAP;

type FloatingWorkingControlProps = {
  readonly colorScheme: "light" | "dark";
  readonly status: FloatingWorkingStatus | null;
  readonly extensionStatus?: { readonly label: string; readonly onPress: () => void } | null;
  readonly devicePreview: { readonly count: number; readonly onPress: () => void } | null;
  readonly browserPreview: { readonly count: number; readonly onPress: () => void } | null;
  readonly showScrollToEnd: boolean;
  readonly onScrollToEnd: () => void;
  readonly onScrollToFinalResponse: (() => void) | null;
  readonly agents: SubagentPillSegment | null;
  readonly onOpenAgents: () => void;
  readonly queuedCount: number;
  readonly onOpenQueue: () => void;
  readonly popoverHeight: SharedValue<number> | null;
  readonly questionLift: {
    readonly progress: SharedValue<number>;
    readonly coverage: SharedValue<number>;
    readonly panelsTop: SharedValue<number>;
    readonly cardTop: SharedValue<number>;
  } | null;
};

export function FloatingWorkingControl(props: FloatingWorkingControlProps) {
  const visible =
    props.status !== null ||
    props.devicePreview !== null ||
    props.browserPreview !== null ||
    props.showScrollToEnd ||
    props.onScrollToFinalResponse !== null ||
    props.agents !== null ||
    props.queuedCount > 0;
  // Keep the glass and arrow slots mounted after their first use for the hide transition.
  const [shown, setShown] = useState(visible);
  if (visible && !shown) setShown(true);
  return visible || shown ? <FloatingWorkingControlContent {...props} /> : null;
}

function FloatingWorkingControlContent(props: FloatingWorkingControlProps) {
  const gt = useGT();
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [overlayWidth, setOverlayWidth] = useState(windowWidth);
  const [queueWidth, setQueueWidth] = useState(0);
  const [actionWidth, setActionWidth] = useState(0);
  const [extensionWidth, setExtensionWidth] = useState(0);
  const extensionStatus = props.extensionStatus ?? null;
  const extensionOnly = props.status?.kind === "extension";
  const useGlass = NATIVE_LIQUID_GLASS_SUPPORTED && !extensionOnly;
  const actions: ReadonlyArray<FloatingStatusAction> =
    props.status?.kind === "goal"
      ? props.status.actions
      : props.status?.kind === "stop" && props.status.action !== null
        ? [props.status.action]
        : [];
  const [agentsWidth, setAgentsWidth] = useState(0);
  const hasQueue = props.queuedCount > 0;
  const hasPreview = props.devicePreview !== null || props.browserPreview !== null;
  const [previewWidth, setPreviewWidth] = useState(0);
  const agents = props.agents;
  const hasAgents = agents !== null;
  const hasUpArrow = props.onScrollToFinalResponse !== null;
  const hasDownArrow = props.showScrollToEnd;
  const hasScrollArrows = hasUpArrow || hasDownArrow;
  const [lastArrows, setLastArrows] = useState<{
    readonly up: boolean;
    readonly down: boolean;
  } | null>(null);
  if (hasScrollArrows && (lastArrows?.up !== hasUpArrow || lastArrows?.down !== hasDownArrow)) {
    setLastArrows({ up: hasUpArrow, down: hasDownArrow });
  }
  const arrowGroupWidth =
    lastArrows?.up && lastArrows.down
      ? SCROLL_ARROW_SIZE * 2 + SCROLL_ARROW_DIVIDER_WIDTH
      : SCROLL_ARROW_SIZE;
  const separationOffset = (CONTROL_GROUP_GAP + arrowGroupWidth) / 2;
  const reservedWidth = 16 + (hasScrollArrows ? arrowGroupWidth + CONTROL_GROUP_GAP : 0);
  const availableLabelWidth = Math.max(
    0,
    Math.min(overlayWidth, windowWidth) -
      reservedWidth -
      (actions.length > 0 ? actionWidth : 0) -
      (hasQueue ? queueWidth : 0) -
      (hasAgents ? agentsWidth : 0) -
      (hasPreview ? previewWidth : 0),
  );
  const labelWidth = Math.max(
    0,
    availableLabelWidth - (extensionStatus === null ? 0 : extensionWidth),
  );
  const separationProgress = useSharedValue(hasScrollArrows ? 1 : 0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated separation value when the scroll controls appear or disappear
  useEffect(() => {
    separationProgress.set(withSpring(hasScrollArrows ? 1 : 0, SCROLL_ARROW_SPRING));
  }, [hasScrollArrows, separationProgress]);

  const { popoverHeight, questionLift } = props;
  const popoverLift = useDerivedValue(() => {
    const height = popoverHeight?.value ?? 0;
    return withTiming(height > 0 ? height + 8 : 0, {
      duration: 180,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  });
  const liftStyle = useAnimatedStyle(() => {
    const cardLift =
      questionLift === null
        ? 0
        : questionLift.progress.value * questionLift.coverage.value -
          questionLift.panelsTop.value -
          questionLift.cardTop.value;
    return { transform: [{ translateY: -Math.max(cardLift, popoverLift.value) }] };
  });
  const arrowTransformStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateX: -separationOffset * (1 - separationProgress.value) }],
    }),
    [separationOffset],
  );
  const standaloneArrowStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (1 - separationProgress.value) * STANDALONE_ARROW_TRAVEL },
      {
        scale:
          STANDALONE_ARROW_MIN_SCALE + (1 - STANDALONE_ARROW_MIN_SCALE) * separationProgress.value,
      },
    ],
  }));
  const arrowContentStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, separationProgress.value * SCROLL_CHROME_MOTION.opacityRamp),
  }));

  // Animate an in-flow sizer for native glass layout. Measure labels at fixed width to avoid repeated animation retargeting.
  const capsuleWidth = useSharedValue<number | null>(null);
  const measuredWidthRef = useRef<number | null>(null);
  const handleLabelLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width === measuredWidthRef.current) {
      return;
    }
    const first = measuredWidthRef.current === null;
    measuredWidthRef.current = width;
    capsuleWidth.set(first ? width : withTiming(width, CONTROL_TIMING));
  };
  const hasStatus = props.status !== null;
  const hasCapsule = hasStatus || hasQueue || hasAgents || hasPreview;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the Reanimated capsule width value and measured width when the status goes away
  useEffect(() => {
    if (!hasStatus) {
      measuredWidthRef.current = null;
      capsuleWidth.set(null);
    }
  }, [capsuleWidth, hasStatus]);
  const capsuleStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateX: separationOffset * (1 - separationProgress.value) }],
    }),
    [separationOffset],
  );
  const capsuleSizerStyle = useAnimatedStyle(() => ({
    width: capsuleWidth.value ?? 0,
  }));

  const previewCompact =
    hasStatus ||
    hasAgents ||
    hasQueue ||
    (props.devicePreview !== null && props.browserPreview !== null);
  const statusInteractive =
    props.status?.kind === "connection" ||
    props.status?.kind === "extension" ||
    props.status?.kind === "child-input";
  const capsuleInteractive =
    statusInteractive ||
    extensionStatus !== null ||
    actions.length > 0 ||
    hasQueue ||
    hasAgents ||
    hasPreview;
  const statusContent =
    props.status !== null ? (
      <View
        pointerEvents={statusInteractive ? "box-none" : "none"}
        className="h-11 items-center justify-center overflow-hidden"
      >
        <Animated.View className="h-11" style={capsuleSizerStyle} />
        <View
          pointerEvents={statusInteractive ? "box-none" : "none"}
          className="absolute h-11 items-center justify-center"
          style={{ width: labelWidth }}
        >
          <FloatingStatusLabel
            key={
              props.status.kind === "extension"
                ? props.status.kind
                : `${props.status.kind}:${props.status.label}`
            }
            status={props.status}
            onLayout={handleLabelLayout}
          />
        </View>
      </View>
    ) : null;

  const capsuleContent = (
    <View className="flex-row items-center">
      {statusContent}
      {extensionStatus !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={extensionStatus.label}
          accessibilityHint={gt("Shows the full Pi status")}
          onPress={extensionStatus.onPress}
          onLayout={(event) => setExtensionWidth(settleWidth(event.nativeEvent.layout.width))}
          style={{ maxWidth: availableLabelWidth * 0.5 }}
          className="h-11 flex-row items-center px-3 active:opacity-70"
        >
          {hasStatus ? <View className="absolute left-0 h-4 w-px bg-border" /> : null}
          <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
            {extensionStatus.label}
          </Text>
        </Pressable>
      ) : null}
      {actions.length > 0 ? (
        <View
          onLayout={(event) => setActionWidth(settleWidth(event.nativeEvent.layout.width))}
          className="h-11 flex-row items-center"
        >
          {actions.map((action) => (
            <Fragment key={action.label}>
              <View className="h-4 w-px bg-border" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={action.accessibilityLabel}
                accessibilityState={{ disabled: action.disabled }}
                disabled={action.disabled}
                onPress={action.onPress}
                className={`h-11 items-center justify-center px-3 active:opacity-70 ${action.disabled ? "opacity-50" : ""}`}
              >
                <Text className="font-t3-medium text-xs text-foreground" numberOfLines={1}>
                  {action.label}
                </Text>
              </Pressable>
            </Fragment>
          ))}
        </View>
      ) : null}
      {hasPreview ? (
        <View
          className="h-11 flex-row items-center"
          onLayout={(event) => setPreviewWidth(settleWidth(event.nativeEvent.layout.width))}
        >
          {hasStatus ? <View className="h-4 w-px bg-border" /> : null}
          {props.devicePreview !== null ? (
            <DevicePreviewButton {...props.devicePreview} compact={previewCompact} />
          ) : null}
          {props.browserPreview !== null ? (
            <BrowserPreviewButton {...props.browserPreview} compact={previewCompact} />
          ) : null}
        </View>
      ) : null}
      {agents !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Open agents, {agents}", { agents: agents.accessibilityLabel })}
          accessibilityHint={gt("Opens this turn's subagents")}
          onPress={props.onOpenAgents}
          onLayout={(event) => setAgentsWidth(settleWidth(event.nativeEvent.layout.width))}
          className="h-11 flex-row items-center gap-1.5 px-3 active:opacity-70"
        >
          {hasStatus || hasPreview ? <View className="absolute left-0 h-4 w-px bg-border" /> : null}
          <SymbolView name="person.2" size={13} tintColorClassName="accent-foreground" />
          <Text className="font-t3-medium text-xs tabular-nums" numberOfLines={1}>
            {agents.label}
          </Text>
        </Pressable>
      ) : null}
      {hasQueue ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt(
            "{count, plural, one {Open queue, {count} message} other {Open queue, {count} messages}}",
            {
              count: props.queuedCount,
            },
          )}
          accessibilityHint={gt("Opens queued messages to send now, edit, or remove")}
          onPress={props.onOpenQueue}
          onLayout={(event) => setQueueWidth(settleWidth(event.nativeEvent.layout.width))}
          style={{ maxWidth: Math.min(overlayWidth, windowWidth) * 0.45 }}
          className="h-11 flex-row items-center gap-2 px-3 active:opacity-70"
        >
          {hasStatus || hasPreview || hasAgents ? (
            <View className="absolute left-0 h-4 w-px bg-border" />
          ) : null}
          <SymbolView name="list.number" size={13} tintColorClassName="accent-foreground" />
          <Text className="shrink font-t3-medium text-xs tabular-nums" numberOfLines={1}>
            {gt("{count, plural, other {{count} queued}}", { count: props.queuedCount })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  const arrowGroup = lastArrows && (
    <ScrollArrowGroup
      visible={hasScrollArrows}
      showUp={lastArrows.up}
      showDown={lastArrows.down}
      onPressUp={props.onScrollToFinalResponse}
      onPressDown={hasDownArrow ? props.onScrollToEnd : null}
    />
  );
  const arrowMotionStyle = hasCapsule ? arrowTransformStyle : standaloneArrowStyle;
  const arrowControl =
    lastArrows === null ? (
      <View pointerEvents="none" style={{ width: arrowGroupWidth }} />
    ) : useGlass ? (
      <AnimatedGlassView
        colorScheme={props.colorScheme}
        glassEffectStyle={{ style: hasScrollArrows ? "regular" : "none", animate: !reducedMotion }}
        isInteractive
        pointerEvents={hasScrollArrows ? "auto" : "none"}
        accessibilityElementsHidden={!hasScrollArrows}
        importantForAccessibility={hasScrollArrows ? "auto" : "no-hide-descendants"}
        className="items-center justify-center overflow-hidden rounded-full"
        style={arrowMotionStyle}
      >
        <Animated.View style={arrowContentStyle}>{arrowGroup}</Animated.View>
      </AnimatedGlassView>
    ) : (
      <Animated.View
        pointerEvents={hasScrollArrows ? "auto" : "none"}
        accessibilityElementsHidden={!hasScrollArrows}
        importantForAccessibility={hasScrollArrows ? "auto" : "no-hide-descendants"}
        className="items-center justify-center overflow-hidden rounded-full border border-border bg-glass-fallback shadow-md shadow-black/10"
        style={[arrowMotionStyle, arrowContentStyle]}
      >
        {arrowGroup}
      </Animated.View>
    );

  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 right-0 z-20 items-center"
      style={[{ top: -CONTROL_OVERLAY_OFFSET }, liftStyle]}
      onLayout={(event) => setOverlayWidth(event.nativeEvent.layout.width)}
      entering={useGlass || extensionOnly || reducedMotion ? undefined : CONTROL_ENTERING}
      exiting={useGlass || extensionOnly || reducedMotion ? undefined : CONTROL_EXITING}
    >
      {hasCapsule && useGlass ? (
        <UniwindGlassContainer
          spacing={GLASS_MERGE_SPACING}
          pointerEvents="box-none"
          className="flex-row items-center gap-4"
        >
          <AnimatedGlassView
            colorScheme={props.colorScheme}
            glassEffectStyle="regular"
            isInteractive={capsuleInteractive}
            pointerEvents={capsuleInteractive ? "box-none" : "none"}
            className="h-11 items-center justify-center overflow-hidden rounded-full"
            style={capsuleStyle}
          >
            {capsuleContent}
          </AnimatedGlassView>

          {arrowControl}
        </UniwindGlassContainer>
      ) : hasCapsule ? (
        <View pointerEvents="box-none" className="flex-row items-center gap-4">
          <Animated.View
            pointerEvents={capsuleInteractive ? "box-none" : "none"}
            className="h-11 items-center justify-center overflow-hidden rounded-full border border-border bg-glass-fallback shadow-md shadow-black/10"
            style={capsuleStyle}
          >
            {capsuleContent}
          </Animated.View>

          {arrowControl}
        </View>
      ) : (
        arrowControl
      )}
    </Animated.View>
  );
}

function FloatingStatusLabel(props: {
  readonly status: FloatingWorkingStatus;
  readonly onLayout: (event: LayoutChangeEvent) => void;
}) {
  if (props.status.kind === "extension") {
    return (
      <StatusLabelRow
        accessibilityLabel={props.status.label}
        accessibilityRole="button"
        onPress={props.status.onPress}
        onLayout={props.onLayout}
        className="gap-1.5"
        animated={false}
      >
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
        <SymbolView name="chevron.down" size={10} tintColorClassName="accent-foreground" />
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "child-input") {
    return (
      <StatusLabelRow
        key="child-input"
        accessibilityLabel={props.status.accessibilityLabel}
        accessibilityRole="button"
        className="gap-2"
        onLayout={props.onLayout}
        onPress={props.status.onPress}
      >
        <SymbolView name="text.bubble" size={13} tintColorClassName="accent-foreground" />
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "connection") {
    return (
      <StatusLabelRow
        key="connection"
        accessibilityLabel={props.status.label}
        accessibilityRole="button"
        className="gap-2"
        onLayout={props.onLayout}
        onPress={props.status.onPress}
      >
        <View className="h-2 w-2 rounded-full bg-red-500" />
        <Text
          className="max-w-[260px] shrink font-t3-medium text-xs text-foreground"
          numberOfLines={1}
        >
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "stop") {
    return (
      <StatusLabelRow
        key="stop"
        accessibilityLabel={props.status.label}
        className="gap-2"
        onLayout={props.onLayout}
      >
        {props.status.unresponsive ? (
          <SymbolView
            name="exclamationmark.triangle"
            size={13}
            tintColorClassName="accent-warning-foreground"
            type="monochrome"
          />
        ) : (
          <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
        )}
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "goal") {
    return (
      <StatusLabelRow
        key="goal"
        accessibilityLabel={props.status.accessibilityLabel}
        className="gap-2"
        onLayout={props.onLayout}
      >
        <SymbolView
          name="target"
          size={13}
          tintColorClassName="accent-foreground"
          type="monochrome"
        />
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  return (
    <StatusLabelRow
      key="preparing"
      accessibilityLabel={props.status.label}
      className="gap-1.5"
      onLayout={props.onLayout}
    >
      <SymbolView
        name="arrow.triangle.branch"
        size={13}
        tintColorClassName="accent-foreground"
        type="monochrome"
      />
      <ShimmeringWorkContent
        className="flex-none"
        textClassName="font-t3-medium"
        compact
        icon="arrow.triangle.branch"
        iconSubtleColor="transparent"
        label={props.status.label}
        showIcon={false}
      />
    </StatusLabelRow>
  );
}

function StatusLabelRow(props: {
  readonly animated?: boolean;
  readonly accessibilityLabel?: string;
  readonly accessibilityRole?: "button";
  readonly className?: string;
  readonly children: ReactNode;
  readonly onLayout: (event: LayoutChangeEvent) => void;
  readonly onPress?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const rowClassName = `h-11 flex-row items-center px-4 ${props.className ?? ""}`;
  return (
    <Animated.View
      className="absolute max-w-full"
      entering={props.animated === false || reducedMotion ? undefined : LABEL_ENTERING}
      exiting={props.animated === false || reducedMotion ? undefined : LABEL_EXITING}
      onLayout={props.onLayout}
    >
      {props.onPress ? (
        <Pressable
          accessibilityLabel={props.accessibilityLabel}
          accessibilityRole={props.accessibilityRole}
          className={`${rowClassName} active:opacity-70`}
          onPress={props.onPress}
        >
          {props.children}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={props.accessibilityLabel} className={rowClassName}>
          {props.children}
        </View>
      )}
    </Animated.View>
  );
}

function ScrollArrowGroup(props: {
  readonly visible: boolean;
  readonly showUp: boolean;
  readonly showDown: boolean;
  readonly onPressUp: (() => void) | null;
  readonly onPressDown: (() => void) | null;
}) {
  const upProgress = useSharedValue(props.showUp ? 1 : 0);
  const downProgress = useSharedValue(props.showDown ? 1 : 0);
  const { visible, showUp, showDown } = props;
  useAnimatedReaction(
    () => ({ visible, up: showUp ? 1 : 0, down: showDown ? 1 : 0 }),
    (next, previous) => {
      if (!next.visible) return;
      upProgress.value = previous?.visible ? withSpring(next.up, SCROLL_ARROW_SPRING) : next.up;
      downProgress.value = previous?.visible
        ? withSpring(next.down, SCROLL_ARROW_SPRING)
        : next.down;
    },
  );
  const dividerStyle = useAnimatedStyle(() => {
    const progress = Math.min(upProgress.value, downProgress.value);
    return {
      width: SCROLL_ARROW_DIVIDER_WIDTH * progress,
      opacity: progress,
      transform: [{ scaleY: 0.4 + 0.6 * progress }],
    };
  });
  return (
    <View className="flex-row items-center">
      <ScrollArrow direction="up" onPress={props.onPressUp} progress={upProgress} />
      <Animated.View
        pointerEvents="none"
        className="h-4 overflow-hidden bg-border"
        style={dividerStyle}
      />
      <ScrollArrow direction="down" onPress={props.onPressDown} progress={downProgress} />
    </View>
  );
}

function ScrollArrow(props: {
  readonly progress: SharedValue<number>;
  readonly direction: "up" | "down";
  readonly onPress: (() => void) | null;
}) {
  const gt = useGT();
  const progress = props.progress;
  const slotStyle = useAnimatedStyle(() => ({ width: SCROLL_ARROW_SIZE * progress.value }));
  const iconStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { scale: SCROLL_ARROW_SLOT_MIN_SCALE + (1 - SCROLL_ARROW_SLOT_MIN_SCALE) * progress.value },
    ],
  }));
  return (
    <Animated.View
      pointerEvents={props.onPress ? "auto" : "none"}
      accessibilityElementsHidden={!props.onPress}
      importantForAccessibility={props.onPress ? "auto" : "no-hide-descendants"}
      className="items-center justify-center overflow-hidden"
      style={slotStyle}
    >
      <Animated.View style={iconStyle}>
        <ControlPill
          accessibilityLabel={
            props.direction === "up" ? gt("Scroll to final response") : gt("Scroll to end")
          }
          className="rounded-none bg-transparent active:opacity-70"
          disabled={props.onPress === null}
          icon={
            props.direction === "up"
              ? { ios: "chevron.up", android: "keyboard_arrow_up" }
              : { ios: "chevron.down", android: "keyboard_arrow_down" }
          }
          onPress={props.onPress ?? undefined}
        />
      </Animated.View>
    </Animated.View>
  );
}

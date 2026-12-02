export const CHAT_LIST_ANCHOR_OFFSET = 16;

export interface ChatListAnchoredEndSpace {
  readonly anchorIndex: number;
  readonly anchorOffset: number;
}

export interface ChatListAnchorOptions {
  readonly anchorOffset?: number;
}

export function resolveChatListAnchoredEndSpace<Item, AnchorId>(
  items: ReadonlyArray<Item>,
  anchorId: AnchorId | null,
  getAnchorId: (item: Item) => AnchorId | null,
  options: ChatListAnchorOptions = {},
): ChatListAnchoredEndSpace | undefined {
  if (anchorId === null) {
    return undefined;
  }

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) {
      continue;
    }

    const itemAnchorId = getAnchorId(item);
    if (itemAnchorId === null) {
      continue;
    }

    return itemAnchorId === anchorId
      ? {
          anchorIndex: index,
          anchorOffset: options.anchorOffset ?? CHAT_LIST_ANCHOR_OFFSET,
        }
      : undefined;
  }

  return undefined;
}

const FINAL_RESPONSE_JUMP_THRESHOLDS = {
  minHiddenAbovePx: 160,
  hiddenAboveViewportFraction: 0.35,
  openingVisibleTopMarginPx: 16,
  openingVisibleViewportFraction: 0.75,
} as const;

export type FinalResponseJumpState =
  | { readonly kind: "idle" }
  | { readonly kind: "offered"; readonly key: string }
  | { readonly kind: "seen"; readonly key: string };

export function finalResponseReadingKey(
  threadKey: string,
  rowId: string,
  rewrite?: { readonly threadId: string; readonly runId: string },
) {
  return JSON.stringify([threadKey, rowId, rewrite?.threadId, rewrite?.runId]);
}

export function readChatListRowHiddenAbovePx(
  list: {
    getState(): { indexByKey(key: string): number | undefined; sizeAtIndex(index: number): number };
    anchorVisibleContent(options: { key: string; hold: false }): { offset: number } | undefined;
  },
  key: string,
  topInset = 0,
): number | null {
  const anchor = list.anchorVisibleContent({ key, hold: false });
  if (!anchor) return null;
  const state = list.getState();
  const index = state.indexByKey(key);
  return index === undefined ? null : Math.min(anchor.offset + topInset, state.sizeAtIndex(index));
}

export function stepFinalResponseJumpState(input: {
  readonly state: FinalResponseJumpState;
  readonly responseKey: string | null;
  readonly hiddenAbovePx: number | null;
  readonly userNavigating?: boolean;
  readonly visibleViewportHeight: number;
}): { readonly state: FinalResponseJumpState; readonly visible: boolean } {
  const { responseKey, hiddenAbovePx, visibleViewportHeight } = input;
  if (responseKey === null) {
    return { state: { kind: "idle" }, visible: false };
  }

  const current: FinalResponseJumpState =
    input.state.kind !== "idle" && input.state.key !== responseKey ? { kind: "idle" } : input.state;

  if (hiddenAbovePx === null || visibleViewportHeight <= 0) {
    return { state: current, visible: false };
  }

  if (current.kind === "seen") {
    return { state: current, visible: false };
  }

  const showThreshold = Math.max(
    FINAL_RESPONSE_JUMP_THRESHOLDS.minHiddenAbovePx,
    Math.round(visibleViewportHeight * FINAL_RESPONSE_JUMP_THRESHOLDS.hiddenAboveViewportFraction),
  );
  const isFarAbove = hiddenAbovePx > showThreshold;
  const isOpeningInView =
    hiddenAbovePx <= FINAL_RESPONSE_JUMP_THRESHOLDS.openingVisibleTopMarginPx &&
    -hiddenAbovePx <
      visibleViewportHeight * FINAL_RESPONSE_JUMP_THRESHOLDS.openingVisibleViewportFraction;

  if (isOpeningInView && (current.kind === "offered" || input.userNavigating)) {
    return { state: { kind: "seen", key: responseKey }, visible: false };
  }
  if (current.kind === "offered") {
    return { state: current, visible: isFarAbove };
  }

  if (isFarAbove) {
    return { state: { kind: "offered", key: responseKey }, visible: true };
  }

  return { state: current, visible: false };
}

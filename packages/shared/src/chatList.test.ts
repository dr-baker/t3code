import { describe, expect, it } from "vite-plus/test";
import {
  type FinalResponseJumpState,
  finalResponseReadingKey,
  readChatListRowHiddenAbovePx,
  stepFinalResponseJumpState,
} from "./chatList.ts";

describe("readChatListRowHiddenAbovePx", () => {
  it("adds topInset to the anchored row offset and returns null when unmeasured", () => {
    const getState = () => ({ indexByKey: () => 0, sizeAtIndex: () => 250 });
    expect(
      readChatListRowHiddenAbovePx(
        { getState, anchorVisibleContent: () => ({ offset: 120 }) },
        "row-1",
        80,
      ),
    ).toBe(200);
    expect(
      readChatListRowHiddenAbovePx(
        { getState, anchorVisibleContent: () => ({ offset: 700 }) },
        "row-1",
      ),
    ).toBe(250);
    expect(
      readChatListRowHiddenAbovePx(
        { getState, anchorVisibleContent: () => undefined },
        "row-1",
        80,
      ),
    ).toBeNull();
  });
});

it("tracks different rewrites sharing a list row independently", () => {
  const first = finalResponseReadingKey("thread", "row", { threadId: "child", runId: "first" });
  const second = finalResponseReadingKey("thread", "row", { threadId: "child", runId: "second" });
  expect(first).not.toBe(second);
});

describe("stepFinalResponseJumpState", () => {
  const idle = { kind: "idle" } as const;
  const offered = { kind: "offered", key: "answer" } as const;
  const seen = { kind: "seen", key: "answer" } as const;
  const measure = (state: FinalResponseJumpState, hiddenAbovePx: number, userNavigating = false) =>
    stepFinalResponseJumpState({
      state,
      responseKey: "answer",
      hiddenAbovePx,
      visibleViewportHeight: 600,
      userNavigating,
    });

  it("offers a long jump until the opening has been read", () => {
    expect(measure(idle, 140)).toEqual({ state: idle, visible: false });
    expect(measure(idle, 500)).toEqual({ state: offered, visible: true });
    expect(measure(offered, 120)).toEqual({ state: offered, visible: false });
    expect(measure(offered, 450)).toEqual({ state: offered, visible: true });
    expect(measure(offered, -16)).toEqual({ state: seen, visible: false });
    expect(measure(seen, 900)).toEqual({ state: seen, visible: false });
  });

  it("distinguishes reading the opening from programmatic transit to the end", () => {
    expect(measure(idle, -1200, true).state).toEqual(idle);
    expect(measure(idle, -16).state).toEqual(idle);
    expect(measure(idle, -16, true).state).toEqual(seen);
  });

  it("resets for a new response or when the latest turn has no final response", () => {
    const measurement = { state: seen, hiddenAbovePx: 500, visibleViewportHeight: 600 };
    expect(stepFinalResponseJumpState({ ...measurement, responseKey: null })).toEqual({
      state: idle,
      visible: false,
    });
    expect(stepFinalResponseJumpState({ ...measurement, responseKey: "next" })).toEqual({
      state: { kind: "offered", key: "next" },
      visible: true,
    });
  });
});

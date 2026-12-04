import { describe, expect, it } from "vite-plus/test";
import {
  estimatePlainUserMessageHeight,
  estimateThreadMarkdownHeight,
} from "./thread-feed-item-size";

const estimate = (text: string, width = 360, scale = 1) =>
  estimateThreadMarkdownHeight(text, width, 16, 23, [21, 19], scale);

describe("thread Markdown row estimates", () => {
  it("joins soft wraps and separates real paragraphs", () => {
    expect(estimate("one\ntwo")).toBe(estimate("one two"));
    expect(estimate("one\n\ntwo")).toBe(54);
  });

  it("includes the native heading margin at the start of the document", () => {
    expect(estimate("one")).toBe(23);
    expect(estimate("## One")).toBeCloseTo(8 + 19 * 1.35);
    expect(estimate("## One\n\ntwo")).toBeCloseTo(8 + 19 * 1.35 + 8 + 23);
  });

  it("retains blank lines and literal Markdown in a fence that is still streaming", () => {
    const open = "````ts\n## hi\n\n```";
    expect(estimate(open)).toBe(24 + 3 * 23);
    expect(estimate(open + "\n````")).toBe(estimate(open));
  });

  it("accounts for list items, available width and accessibility text scaling", () => {
    expect(estimate("- one\n- two")).toBeGreaterThan(estimate("one two"));
    expect(estimate("a".repeat(45), 180)).toBeGreaterThan(estimate("a".repeat(45)));
    expect(estimate("a".repeat(45), 360, 2)).toBeGreaterThan(estimate("a".repeat(45)));
  });
});

describe("uncached user bubble estimates", () => {
  const estimateUser = (text: string, grouped = false) =>
    estimatePlainUserMessageHeight(text, 290, 16, 23, 1, grouped);

  it("includes padding, copy controls and grouped row spacing", () => {
    expect(estimateUser("short")).toBe(79);
    expect(estimateUser("first line\nsecond line")).toBe(102);
    expect(estimateUser("short", true)).toBe(75.5);
  });

  it("leaves structured and collapsible bodies to native measurement", () => {
    expect(estimateUser("![preview](photo.png)")).toBeUndefined();
    expect(estimateUser("word ".repeat(140))).toBeUndefined();
  });
});

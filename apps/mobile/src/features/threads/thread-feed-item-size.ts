import { THREAD_WORK_ROW_MIN_HEIGHT } from "../../lib/layout";
import type { ThreadFeedEntry } from "../../lib/threadActivity";

// Content-driven rows must be measured by LegendList: returning a fixed size
// makes the list skip native measurement entirely.
const TURN_FOLD_HEIGHT = 42;
const WORK_GROUP_TOGGLE_HEIGHT = THREAD_WORK_ROW_MIN_HEIGHT;

export function resolveThreadFeedFixedItemSize(
  entryType: ThreadFeedEntry["type"],
): number | undefined {
  switch (entryType) {
    case "run-fold":
      return TURN_FOLD_HEIGHT;
    case "work-toggle":
      return WORK_GROUP_TOGGLE_HEIGHT;
    case "activity-group":
    case "message":
      return undefined;
  }
}

/** Estimates the Markdown body only. Native text layout still determines the row's height. */
export function estimateThreadMarkdownHeight(
  text: string,
  width: number,
  fontSize: number,
  lineHeight: number,
  headingFontSizes: readonly number[] | undefined,
  fontScale: number,
): number {
  const bodyLine = lineHeight * fontScale;
  const columns = Math.max(1, width / (fontSize * fontScale * 0.5));
  // Keep initialization bounded for tool output and large pasted documents.
  if (text.length > 16_384) return Math.ceil(text.length / columns) * bodyLine;

  let height = 0;
  let paragraphLength = 0;
  let fence = "";
  let codeLines = 0;
  const addBlock = (blockHeight: number, leadingMargin = 0) => {
    height += height > 0 ? 8 : leadingMargin;
    height += blockHeight;
  };
  const flushParagraph = () => {
    if (paragraphLength === 0) return;
    addBlock(Math.ceil(paragraphLength / columns) * bodyLine);
    paragraphLength = 0;
  };
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (fence) {
      if (trimmed.startsWith(fence) && trimmed.replaceAll(fence[0]!, "") === "") {
        addBlock(24 + Math.max(1, codeLines) * bodyLine);
        fence = "";
      } else {
        codeLines++;
      }
      continue;
    }
    const opening = /^(`{3,}|~{3,})/.exec(trimmed);
    if (opening) {
      flushParagraph();
      fence = opening[1]!;
      codeLines = 0;
      continue;
    }
    const heading = /^(#{1,6})\s+/.exec(trimmed);
    if (heading) {
      flushParagraph();
      const size = headingFontSizes?.[heading[1]!.length - 1] ?? fontSize;
      const length = trimmed.length - heading[0].length;
      addBlock(
        Math.max(1, Math.ceil((length * size) / (columns * fontSize))) * size * 1.35 * fontScale,
        8,
      );
    } else if (/^(?:[-+*]|\d+[.)])\s+/.test(trimmed)) {
      flushParagraph();
      // The list marker and indentation reduce the space for wrapped text.
      addBlock(Math.ceil(trimmed.length / Math.max(1, columns - 3)) * bodyLine);
    } else if (!trimmed) {
      flushParagraph();
    } else {
      paragraphLength += trimmed.length + (paragraphLength > 0 ? 1 : 0);
    }
  }
  flushParagraph();
  if (fence) addBlock(24 + Math.max(1, codeLines) * bodyLine);
  return Math.max(bodyLine, height);
}

/** Ordinary text bubbles preserve authored line breaks and have a copy control below the body. */
export function estimatePlainUserMessageHeight(
  text: string,
  width: number,
  fontSize: number,
  lineHeight: number,
  fontScale: number,
  groupedWithNext: boolean,
): number | undefined {
  if (
    !text.trim() ||
    text.length > 1_024 ||
    /[<>`|]|!\[|\]\(|^\s*(?:#{1,6}\s|[-+*]\s|\d+[.)]\s)/m.test(text)
  )
    return undefined;
  const columns = Math.max(1, width / (fontSize * fontScale * 0.5));
  let lines = 0;
  for (const line of text.split(/\r?\n/)) lines += Math.max(1, Math.ceil(line.length / columns));
  const bodyHeight = lines * lineHeight * fontScale;
  // Taller bubbles can mount a fold toggle or clipped viewport after native measurement.
  if (bodyHeight >= 176) return undefined;
  const bubblePadding = 2 * 8.75;
  const controls = 3.5 + Math.max(28, lineHeight * fontScale);
  return bodyHeight + bubblePadding + controls + (groupedWithNext ? 3.5 : 7);
}

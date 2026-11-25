import {
  THREAD_WATCH_OVERSIGHT_DEFAULTS,
  type ThreadId,
  type ThreadWatchOversight,
} from "@t3tools/contracts";

export interface QuietWatchCheckIn {
  readonly note: string | null;
}

export interface WatchCheckInPresentation {
  readonly watchedThreadId: ThreadId;
  readonly watchedThreadTitle: string | null;
  readonly note: string | null;
  readonly summary: string | null;
}

const QUIET_ACK_PREFIX = THREAD_WATCH_OVERSIGHT_DEFAULTS.quietAckToken.toLowerCase();

/**
 * Matches a parent thread's quiet oversight ack (`[watch:ok]` plus optional 1-line note).
 * Only matches when the token leads the response so normal user-facing messages never collapse.
 */
export function parseQuietWatchCheckIn(text: string): QuietWatchCheckIn | null {
  const trimmed = text.trim();
  if (!trimmed.toLowerCase().startsWith(QUIET_ACK_PREFIX)) return null;
  const remainder = trimmed.slice(QUIET_ACK_PREFIX.length);
  if (remainder.length > 0 && !/[\s:.,—–-]/.test(remainder[0]!)) return null;
  const cleaned = remainder.replace(/^[\s:.,—–-]+/, "").trim();
  if (cleaned.length === 0) return { note: null };
  const firstLine = cleaned.split(/\r?\n/, 1)[0]?.trim() ?? "";
  return { note: firstLine.length > 0 ? firstLine : null };
}

/** Strips the leading `[watch:ok]` protocol token for human-facing expanded display. */
export function stripQuietWatchCheckInPrefix(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.toLowerCase().startsWith(QUIET_ACK_PREFIX)) return text;
  const remainder = trimmed.slice(QUIET_ACK_PREFIX.length);
  if (remainder.length > 0 && !/[\s:.,—–-]/.test(remainder[0]!)) return text;
  const cleaned = remainder.replace(/^[\s:.,—–-]+/, "").trim();
  return cleaned.length > 0 ? cleaned : "On track.";
}

export function cleanWatchCheckInNote(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractWatchedThreadTitleFromSummary(
  summary: string | null | undefined,
): string | null {
  if (!summary) return null;
  const trimmed = summary.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(.*)\s+\([^()]+\)$/);
  const title = (match ? match[1] : trimmed)?.trim() ?? "";
  return title.length > 0 ? title : null;
}

export function extractWatchWakeReasonFromSummary(
  summary: string | null | undefined,
): string | null {
  if (!summary) return null;
  const match = summary.trim().match(/\(([^()]+)\)$/);
  const reason = match?.[1]?.trim() ?? "";
  return reason.length > 0 ? reason : null;
}

export function formatQuietWatchCheckInLabel(input: {
  readonly note: string | null;
  readonly summary?: string | null;
}): string {
  const raw = input.note ?? input.summary?.trim() ?? null;
  const detail = raw ? cleanWatchCheckInNote(raw) : "";
  if (!detail) return "Watch: On track";
  return `Watch: On track · ${detail}`;
}

export function formatWatchOversightCadence(oversight: ThreadWatchOversight): string {
  const minutes = Math.round(oversight.everySeconds / 60);
  const timeLabel =
    oversight.everySeconds % 60 === 0 && minutes >= 1
      ? `${minutes}m`
      : `${oversight.everySeconds}s`;
  return `Oversight · ${oversight.everyItems} items / ${timeLabel}`;
}

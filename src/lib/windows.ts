import { LOG_SPAN } from "@/config/chainfacts";

/*
 * Block windows for log scans. The official Robinhood Chain RPC answers one getLogs over at most 10,000,000 blocks when the
 * query names one address and one value per topic position, and at most 10,000 logs per answer. Windows are aligned to
 * multiples of the span so a finished window has a stable cache key, and the newest window ends at the head.
 */

export type Window = { from: number; to: number };

/** Aligned windows covering [start, head], newest first. */
export function planWindows(start: number, head: number, span = LOG_SPAN): Window[] {
  if (head < start) return [];
  const out: Window[] = [];
  for (let from = Math.floor(start / span) * span; from <= head; from += span) {
    out.push({ from: Math.max(from, start), to: Math.min(from + span - 1, head) });
  }
  return out.reverse();
}

/** Splits a window in two halves (for answers over the log limit or a node timeout). Null when it cannot shrink further. */
export function halve(w: Window, minSpan = 500): [Window, Window] | null {
  const size = w.to - w.from + 1;
  if (size <= minSpan) return null;
  const mid = w.from + Math.floor(size / 2) - 1;
  return [
    { from: w.from, to: mid },
    { from: mid + 1, to: w.to },
  ];
}

/** True when an RPC error message means "this query is too big", so the window should be split rather than retried. */
export function isTooBig(message: string): boolean {
  return /exceeds limit|too many (logs|results)|query timed out|log query timed out|response too large|response size/i.test(message);
}

/** True when an RPC error means "busy, come back later". */
export function isBusy(message: string): boolean {
  return /429|too many requests|rate limit/i.test(message);
}

/** A finished window (its end is far enough below the head) never changes, so its result can be kept for a long time. */
export function isSettled(w: Window, head: number, margin = 2_000): boolean {
  return w.to <= head - margin;
}

/**
 * Review-history presentation and its Alt+H opener.
 *
 * The dialog is shared by Review, Browse, Quick Search, and the note editor, so
 * the key chord and every value format live here and stay testable without
 * rendering a panel.
 */

export interface ReviewHistoryShortcutInput {
  key: string;
  /** Physical key, used when `key` is layout-specific (Alt+H reports "h"). */
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  /** AltGr reports Ctrl+Alt on many layouts. */
  altGraph?: boolean;
  target?: Element | null;
}

/** Surfaces that keep every key while they are open. */
const BLOCKING_SELECTOR =
  "[role='dialog'][aria-modal='true'], [role='menu'], [role='menubar']";

/** Text entry, where Alt+H may be an AltGr character on some layouts. */
const EDITABLE_SELECTOR =
  "input, textarea, select, [contenteditable='true']";

/**
 * True when the event is plain Alt+H. Panels that only listen while the
 * keyboard is in a search box or a field editor pass `allowEditable` so the
 * chord still works there; Review keeps the default and lets a typing target
 * own the key.
 */
export function resolveReviewHistoryOpenShortcut(
  input: ReviewHistoryShortcutInput,
  options: { allowEditable?: boolean } = {},
): boolean {
  if (input.repeat || input.isComposing || input.altGraph) {
    return false;
  }
  if (!input.altKey || input.ctrlKey || input.metaKey || input.shiftKey) {
    return false;
  }
  if (input.key.toLowerCase() !== "h" && input.code !== "KeyH") {
    return false;
  }
  const target = input.target;
  if (target?.closest(BLOCKING_SELECTOR) != null) {
    return false;
  }
  if (!options.allowEditable && target?.closest(EDITABLE_SELECTOR) != null) {
    return false;
  }
  return true;
}

/**
 * Whether an Alt+H keydown belongs to the Review surface.
 *
 * Focus and Theater cover the shell, so the visible card owns the key even
 * when focus was left on the control that opened the mode (or on a command
 * palette that has just closed). Normal mode only claims keys aimed inside the
 * Review pane, so another pane's Alt+H stays its own.
 */
export function reviewShortcutOwnsTarget(
  root: Element | null,
  target: Node | null,
  presentationMode: "normal" | "focus" | "theater",
): boolean {
  if (presentationMode !== "normal") {
    return true;
  }
  if (root === null || target === null) {
    return true;
  }
  const owner = root.ownerDocument;
  return (
    target === owner ||
    target === owner.body ||
    target === owner.documentElement ||
    root.contains(target)
  );
}

const GRADES = ["Again", "Hard", "Good", "Easy"] as const;

export function historyGradeLabel(rating: number): string {
  return GRADES[rating - 1] ?? `Rating ${rating}`;
}

/** The review-log sequence is zero-based; the dialog shows a one-based No. */
export function formatHistoryNo(sequence: number, rating: number): string {
  return `${sequence + 1}${rating === 1 ? " (f)" : ""}`;
}

export function formatHistoryRep(reps: number, lapses: number): string {
  return `${reps}:${lapses}`;
}

/**
 * Re-punctuate a server-provided study day (`YYYY-MM-DD`) as the dialog's
 * fixed-width `yyyy.mm.dd`. The value is a date label, not an instant, so it is
 * never shifted through the viewer's timezone.
 */
export function formatHistoryStudyDay(
  value: string | null | undefined,
): string {
  if (value === null || value === undefined) {
    return "—";
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match === null ? "—" : `${match[1]}.${match[2]}.${match[3]}`;
}

interface WallClock {
  date: string;
  time: string;
}

function wallClockParts(
  instant: string,
  utcOffsetMinutes: number,
): WallClock | null {
  const parsed = Date.parse(instant);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  const shifted = new Date(parsed + utcOffsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  const hours = String(shifted.getUTCHours()).padStart(2, "0");
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
  const seconds = String(shifted.getUTCSeconds()).padStart(2, "0");
  return {
    // Fixed-width yyyy.mm.dd keeps the separator and time aligned across rows.
    date: `${year}.${month}.${day}`,
    time: `${hours}:${minutes}:${seconds}`,
  };
}

/**
 * Render the review instant in the wall-clock offset stored with the log, so a
 * later timezone change does not rewrite history. The date and time stay
 * separate so the two-tone cell can mute the time.
 */
export interface HistoryDateTimeParts {
  date: string;
  time: string;
  /** True when ``time`` is the "Future" placeholder, not a clock time. */
  future: boolean;
}

export function historyDateTimeParts(
  reviewTime: string,
  utcOffsetMinutes: number,
): HistoryDateTimeParts | null {
  const parts = wallClockParts(reviewTime, utcOffsetMinutes);
  return parts === null
    ? null
    : { date: parts.date, time: parts.time, future: false };
}

/**
 * The Next row shows the due date, but only a short-term (Learning or
 * Relearning) card has a meaningful clock time; a later review can happen any
 * time that day, so its time reads "Future".
 */
export function historyNextDateTimeParts(
  due: string,
  utcOffsetMinutes: number,
  showTime: boolean,
): HistoryDateTimeParts | null {
  const parts = wallClockParts(due, utcOffsetMinutes);
  return parts === null
    ? null
    : {
        date: parts.date,
        time: showTime ? parts.time : "Future",
        future: !showTime,
      };
}

/**
 * A scheduled interval in seconds as minutes, hours, or whole days. Reviewed
 * rows show the interval that brought the repetition in and Next shows the
 * pending one; a sub-day step reads in minutes or hours, and null reads as a
 * dash.
 */
export function formatHistoryIntervalSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "—";
  }
  if (seconds < 3_600) {
    return `${Math.max(1, Math.round(seconds / 60))}m`;
  }
  if (seconds < 86_400) {
    const hours = seconds / 3_600;
    return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)}h`;
  }
  const days = Math.max(1, Math.round(seconds / 86_400));
  return `${days} ${days === 1 ? "day" : "days"}`;
}

export function formatHistoryDuration(milliseconds: number | null): string {
  if (milliseconds === null || !Number.isFinite(milliseconds)) {
    return "—";
  }
  if (milliseconds < 60_000) {
    return `${(milliseconds / 1000).toFixed(1)}s`;
  }
  const totalSeconds = Math.round(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}m ${seconds}s`;
}

export function formatHistoryRetrievability(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return `${(value * 100).toFixed(2)}%`;
}

export function formatHistoryMemory(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return value.toFixed(2);
}

export function formatHistoryRetention(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return `${Math.round(value * 100)}%`;
}

export function historyRetentionSourceLabel(
  source: string | null | undefined,
): string {
  switch (source) {
    case "card":
      return "card override";
    case "deck":
      return "deck override";
    case "preset":
      return "preset default";
    default:
      return "unknown source";
  }
}

export type HistoryRetentionScope = "next" | "review";

export function historyRetentionTitle(
  value: number | null,
  source: string | null | undefined,
  scope: HistoryRetentionScope,
): string {
  if (value === null || !Number.isFinite(value)) {
    return "Desired retention is unavailable for this repetition.";
  }
  const origin = historyRetentionSourceLabel(source);
  return scope === "next"
    ? `Current desired retention (${origin}); it will govern the next review. Int came from the last review's setting.`
    : `Desired retention in effect when this review was graded (${origin}). Its resulting interval appears on the newer row's Int.`;
}


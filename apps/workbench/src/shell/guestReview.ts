/**
 * Pure helpers for guest review batches (ADR 0252).
 *
 * A guest batch is a layer over the Review pane's held live queue: the reviewer
 * picks cards in Quick Find, confirms a mode, and reviews them without changing
 * the live queue, session, stream, clock, or scroll. These helpers live in the
 * shell so the pane and the unit tests share one definition of the mode ladder,
 * the preflight reasons, and the batch cursor.
 *
 * Mode boundaries within the selected scope (`include_new` respected):
 *
 * - Standard: active and due (D), plus new within the normal new limit.
 * - Forced: active and (due (D) or not reviewed today (N)); limits bypassed.
 * - Cram: every active card; only the first grade per study day is
 *   authoritative, later grades are practice-only.
 *
 * The queue membership of a card encodes D and N, so classification reads the
 * probe's queue flags rather than re-deriving study days here.
 */

import {
  FsrsCardsApiError,
  type ReviewStreamItemOut,
  type ReviewStreamOut,
} from "@fsrs-cards/api-client";

export type GuestMode = "standard" | "forced" | "cram";

/** A single card resolves through the ladder; a batch chooses a mode. */
export type GuestBatchMode = GuestMode | "auto";

export interface GuestBatchRequest {
  cardIds: string[];
  mode: GuestBatchMode;
  label?: string;
}

export type GuestSkipReason =
  | "not due"
  | "over limit"
  | "reviewed today"
  | "suspended"
  | "buried"
  | "live card"
  | "missing";

/**
 * One card's availability in each mode, from the preflight queue queries.
 *
 * `present` means the card still exists (a search row or remembered content
 * found it); it defaults to true so a probe only has to say when it is missing.
 */
export interface GuestCardProbe {
  cardId: string;
  inStandard: boolean;
  inForced: boolean;
  inCram: boolean;
  /**
   * True when the card is active but not due (a future learning step or a
   * future review due date), supplied by the preflight from the search row's
   * `days_until_due`/`state` or the reschedule context probe. Such a card can
   * be Forced-only because it is not due, not because a daily limit excluded
   * it.
   */
  notDue?: boolean;
  /** The card currently on screen in the target Review pane. */
  live?: boolean;
  suspended?: boolean;
  buried?: boolean;
  present?: boolean;
}

export interface GuestCardClassification {
  cardId: string;
  reason: GuestSkipReason | null;
}

export interface GuestPreflight {
  mode: GuestMode;
  eligible: string[];
  skipped: Array<{ cardId: string; reason: GuestSkipReason }>;
}

/**
 * The single-card ladder: use the first mode whose queue serves the card, in
 * Standard -> Forced -> Cram order. `null` means no mode can review it.
 */
export function resolveSingleCardMode(availability: {
  standard: boolean;
  forced: boolean;
  cram: boolean;
}): GuestMode | null {
  if (availability.standard) {
    return "standard";
  }
  if (availability.forced) {
    return "forced";
  }
  if (availability.cram) {
    return "cram";
  }
  return null;
}

/**
 * Why one card cannot join (or is excluded from) a guest batch.
 *
 * Priority: a live card, a suspended card, and a buried card are always
 * skipped, even when they appear in the target queue. Queue membership in the
 * target mode means the card is eligible. Otherwise the reason follows the
 * mode boundary: Standard excludes a Forced-only future card (not due) as
 * "not due", and other Forced-only cards as over limit; Cram-only cards are
 * "reviewed today". Forced excludes Cram-only cards as reviewed today; a card
 * missing from the library is missing. "not due" is also the defensive
 * fallback: the queues encode D and N, so it only appears for an inconsistent
 * probe.
 */
export function classifyGuestCard(
  probe: GuestCardProbe,
  mode: GuestMode,
): GuestCardClassification {
  if (probe.live) {
    return { cardId: probe.cardId, reason: "live card" };
  }
  if (probe.suspended) {
    return { cardId: probe.cardId, reason: "suspended" };
  }
  if (probe.buried) {
    return { cardId: probe.cardId, reason: "buried" };
  }

  const inTarget =
    mode === "standard"
      ? probe.inStandard
      : mode === "forced"
        ? probe.inForced
        : probe.inCram;
  if (inTarget) {
    return { cardId: probe.cardId, reason: null };
  }

  if (mode === "standard") {
    if (probe.inForced) {
      return {
        cardId: probe.cardId,
        reason: probe.notDue === true ? "not due" : "over limit",
      };
    }
    if (probe.inCram) {
      return { cardId: probe.cardId, reason: "reviewed today" };
    }
  } else if (mode === "forced" && probe.inCram) {
    return { cardId: probe.cardId, reason: "reviewed today" };
  }

  if (probe.present === false) {
    return { cardId: probe.cardId, reason: "missing" };
  }
  return { cardId: probe.cardId, reason: "not due" };
}

/** Classify every probe, preserving the caller's (selection) order. */
export function classifyGuestCards(
  probes: readonly GuestCardProbe[],
  mode: GuestMode,
): GuestPreflight {
  const eligible: string[] = [];
  const skipped: Array<{ cardId: string; reason: GuestSkipReason }> = [];
  for (const probe of probes) {
    const classification = classifyGuestCard(probe, mode);
    if (classification.reason === null) {
      eligible.push(classification.cardId);
    } else {
      skipped.push({
        cardId: classification.cardId,
        reason: classification.reason,
      });
    }
  }
  return { mode, eligible, skipped };
}

/**
 * Filter the mode's server queue down to the requested cards, preserving the
 * SERVER order (the batch order is queue order, not selection order). Repeated
 * requested ids are deduplicated by the set.
 */
export function guestItems(
  cardIds: readonly string[],
  queue: ReviewStreamOut,
): ReviewStreamItemOut[] {
  const requested = new Set(cardIds);
  return queue.items.filter((item) => requested.has(item.card_id));
}

export interface GuestBatchState {
  mode: GuestMode;
  items: ReviewStreamItemOut[];
  index: number;
  label: string | null;
}

/** `null` when there is nothing to review. */
export function startGuestBatchState(
  items: readonly ReviewStreamItemOut[],
  mode: GuestMode,
  label: string | null,
): GuestBatchState | null {
  if (items.length === 0) {
    return null;
  }
  return { mode, items: [...items], index: 0, label };
}

export function guestCurrentItem(
  state: GuestBatchState,
): ReviewStreamItemOut | null {
  return state.items[state.index] ?? null;
}

/** `null` once the last card has been passed. */
export function guestAdvance(state: GuestBatchState): GuestBatchState | null {
  const index = state.index + 1;
  if (index >= state.items.length) {
    return null;
  }
  return { ...state, index };
}

/**
 * Return the cursor to a graded card after an undo.
 *
 * The batch keeps every card it was started with; advancing only moves the
 * cursor, so "Card X of N" still describes the original selection. The graded
 * card is therefore usually still listed: put the cursor back on it instead of
 * inserting a duplicate. A card missing from the list (defensive) is inserted
 * at the clamped position.
 */
export function guestReinsert(
  state: GuestBatchState,
  item: ReviewStreamItemOut,
  index: number,
): GuestBatchState {
  const existing = state.items.findIndex(
    (row) => row.card_id === item.card_id,
  );
  if (existing >= 0) {
    return { ...state, index: existing };
  }
  const clamped = Math.max(0, Math.min(index, state.items.length));
  const items = [
    ...state.items.slice(0, clamped),
    item,
    ...state.items.slice(clamped),
  ];
  return { ...state, items, index: clamped };
}

/**
 * A display key unique per card state, repetition count, and due instant, so a
 * regraded card renders a fresh surface while an unchanged guest card reuses
 * its own. The mode is deliberately not part of the key: switching a batch from
 * Standard to Forced after a daily-limit 409 is the same repetition and must
 * keep the reviewer's side, selection, and presentation intact.
 */
export function guestDisplayKey(
  item: ReviewStreamItemOut,
  _mode: GuestMode,
): string {
  return `guest:${item.card_id}:${item.state}:${item.reps}:${item.due}`;
}

/** Cram practice grades are not stream reviews. */
export function guestHistorySource(mode: GuestMode): "stream" | "cram" {
  return mode === "cram" ? "cram" : "stream";
}

/**
 * The real submission was refused by the daily allowance. Only this exact
 * refusal can pause a guest batch; other errors are real errors.
 */
export function isDailyLimitError(error: unknown): boolean {
  if (error instanceof FsrsCardsApiError) {
    return error.code === "daily_limit_exceeded";
  }
  const record =
    typeof error === "object" && error !== null
      ? (error as Record<string, unknown>)
      : null;
  return (
    record?.code === "daily_limit_exceeded" &&
    (record.status === undefined || record.status === 409)
  );
}

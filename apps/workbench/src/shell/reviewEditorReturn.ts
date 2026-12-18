/**
 * The Review card kept outside the pane for the Notes-editor round trip.
 *
 * Opening the Notes editor replaces the Review pane in the layout, so the pane
 * remounts when the editor closes. Everything the pane held in component state
 * is lost: the live card, the graded "Next card" pause, and the ad-hoc/cram
 * request. This store carries that state across the round trip so Review comes
 * back on the card that was edited instead of moving the queue.
 *
 * The store lives for the app run and is keyed by Review panel id, like
 * `reviewTrailStore`. A record is consumed once on the return mount and cleared
 * when the learner really advances.
 */

import type {
  PresentationOut,
  PreviewOutcomeOut,
  ReviewStreamItemOut,
  ReviewStreamOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";

import type { AdHocReviewRequest } from "./adHocReview";
import type { GuestMode } from "./guestReview";
import {
  fromSessionItem,
  fromStreamItem,
  type ReviewCardView,
} from "./reviewCard";
import type { PeekClockSnapshot, PeekSide } from "./reviewPeek";

/**
 * The grade that leaves its card on screen until the learner presses Next
 * card. The queue update the server already applied is held here and lands
 * only when the learner moves on.
 */
export interface PendingAdvance {
  /** The queue state to show next; null means reload the stream. */
  sessionState: SessionStateOut | null;
  /** The graded review completed the set; announce it when Next is pressed. */
  ended: boolean;
  /** The grade the pause is showing, needed when the card joins the trail. */
  rating: number;
  /** Review log id, or the client idempotency id for a cram practice card. */
  entryId: string;
}

/** A cram queue is local, so its progress has to cross the round trip too. */
export interface ReviewEditorCramState {
  readonly original: ReviewStreamOut;
  readonly graded: readonly string[];
  readonly practice: PreviewOutcomeOut | null;
}

/**
 * The live card's held surface while a guest batch runs. The batch overlays the
 * live queue without touching it, so the exact surface, clock, and scroll have
 * to survive the Notes-editor round trip and come back when the batch ends.
 */
export interface GuestSurfaceSnapshot {
  readonly displayKey: string | null;
  readonly cardId: string | null;
  readonly returnedCard: { item: ReviewCardView; displayKey: string } | null;
  readonly revealed: boolean;
  readonly selectedOptionIds: readonly string[];
  readonly typedInput: string;
  readonly typedInputs: Readonly<Record<string, string>>;
  readonly presentation: PresentationOut | null;
  readonly servedPresentation: {
    readonly key: string | null;
    readonly promise: Promise<PresentationOut>;
  } | null;
  readonly scrollTop: number;
  readonly stopTimerOnAnswer: boolean;
}

/** A guest batch's cursor and the live surface it holds, kept across a remount. */
export interface ReviewEditorGuest {
  readonly mode: GuestMode;
  readonly items: readonly ReviewStreamItemOut[];
  readonly index: number;
  readonly label: string | null;
  readonly surface: GuestSurfaceSnapshot | null;
  /** The held live clock; the batch interval is removed when the batch ends. */
  readonly clock: PeekClockSnapshot | null;
  readonly skipped: number;
  /** Notes already graded in this batch, so a sibling is not served again. */
  readonly gradedNoteIds: readonly string[];
}

/**
 * A past card that was on screen when the editor opened. The live card stays
 * underneath, so the return mount restores both layers and leaves the peek
 * with the same side and clock snapshot it had.
 */
export interface ReviewEditorPeek {
  /** Trail entry id; indexes shift when other panes write the trail. */
  readonly entryId: string;
  readonly side: PeekSide;
  readonly clock: PeekClockSnapshot | null;
}

export interface ReviewEditorReturn {
  /** The live card at the moment the editor opened. */
  readonly cardId: string;
  /** Its display key before the edit; keeps ids and presentations stable. */
  readonly displayKey: string;
  /** A snapshot, used when the card has left the freshly loaded queue. */
  readonly item: ReviewCardView;
  /** The graded pause that was showing, if any. */
  readonly pending: PendingAdvance | null;
  readonly revealed: boolean;
  readonly selectedOptionIds: readonly string[];
  readonly typedInput: string;
  readonly typedInputs: Readonly<Record<string, string>>;
  readonly presentation: PresentationOut | null;
  readonly frozenMs: number | null;
  readonly adHoc: AdHocReviewRequest | null;
  readonly cram: ReviewEditorCramState | null;
  /** A guest batch that owns the surface when the editor opened. */
  readonly guest: ReviewEditorGuest | null;
  /** A past card that was being compared when the editor opened. */
  readonly peek: ReviewEditorPeek | null;
}

export interface ReviewEditorReturnPlan {
  readonly item: ReviewCardView;
  readonly displayKey: string;
  /** The pause to restore, rebound to the freshly loaded session when active. */
  readonly pending: PendingAdvance | null;
  /** True when the item is the stored snapshot and its content must be refetched. */
  readonly needsContent: boolean;
}

const returns = new Map<string, ReviewEditorReturn>();

function freezeReturn(value: ReviewEditorReturn): ReviewEditorReturn {
  return Object.freeze({
    ...value,
    selectedOptionIds: Object.freeze([...value.selectedOptionIds]),
    typedInputs: Object.freeze({ ...value.typedInputs }),
    cram: value.cram
      ? Object.freeze({
          ...value.cram,
          graded: Object.freeze([...value.cram.graded]),
        })
      : null,
    peek: value.peek
      ? Object.freeze({
          ...value.peek,
          clock: value.peek.clock ? Object.freeze({ ...value.peek.clock }) : null,
        })
      : null,
    guest: value.guest
      ? Object.freeze({
          ...value.guest,
          items: Object.freeze([...value.guest.items]),
          gradedNoteIds: Object.freeze([...value.guest.gradedNoteIds]),
          surface: value.guest.surface
            ? Object.freeze({
                ...value.guest.surface,
                selectedOptionIds: Object.freeze([
                  ...value.guest.surface.selectedOptionIds,
                ]),
                typedInputs: Object.freeze({
                  ...value.guest.surface.typedInputs,
                }),
              })
            : null,
        })
      : null,
  });
}

export function rememberReviewEditorReturn(
  panelId: string,
  value: ReviewEditorReturn,
): void {
  returns.set(panelId, freezeReturn(value));
}

export function peekReviewEditorReturn(
  panelId: string,
): ReviewEditorReturn | null {
  return returns.get(panelId) ?? null;
}

/** Consume the record; a later Review mount must not reapply a stale card. */
export function takeReviewEditorReturn(
  panelId: string,
): ReviewEditorReturn | null {
  const value = returns.get(panelId) ?? null;
  returns.delete(panelId);
  return value;
}

export function clearReviewEditorReturn(panelId: string): void {
  returns.delete(panelId);
}

/** Test helper: forget every stored record. */
export function resetReviewEditorReturns(): void {
  returns.clear();
}

function snapshotPlan(
  stored: ReviewEditorReturn,
): ReviewEditorReturnPlan {
  return {
    item: stored.item,
    displayKey: stored.displayKey,
    pending: stored.pending,
    needsContent: true,
  };
}

/**
 * Decide what the remounted Review pane should show.
 *
 * The freshly loaded queue is authoritative: the stored card is only restored
 * when it is still the card the server presents, or when it is the graded card
 * whose pause was holding the advance. Anything else returns ``null`` so the
 * pane shows the server head.
 */
export function planReviewEditorReturn(
  stored: ReviewEditorReturn,
  state: SessionStateOut | null,
  stream: ReviewStreamOut | null,
): ReviewEditorReturnPlan | null {
  const active = state?.session.status === "active" ? state : null;
  const pending = stored.pending;

  if (pending?.sessionState) {
    const pendingSession = pending.sessionState.session;
    if (pendingSession.status === "active") {
      // The same session must still be the one the pause belonged to.
      if (active?.session.session_id !== pendingSession.session_id) {
        return null;
      }
      const fresh = active.items.find((item) => item.card_id === stored.cardId);
      return {
        item: fresh ? fromSessionItem(fresh) : stored.item,
        displayKey: stored.displayKey,
        pending: { ...pending, sessionState: active },
        needsContent: fresh === undefined,
      };
    }
    // The graded card ended the set. A different active session means the
    // learner moved on while the editor was open.
    if (active && active.session.session_id !== pendingSession.session_id) {
      return null;
    }
    const fresh = state?.items.find((item) => item.card_id === stored.cardId);
    return {
      item: fresh ? fromSessionItem(fresh) : stored.item,
      displayKey: stored.displayKey,
      pending,
      needsContent: fresh === undefined,
    };
  }

  if (pending) {
    // A sessionless pause: the graded card left the stream, and it must not be
    // restored under a session that appeared while the editor was open.
    if (active) {
      return null;
    }
    return snapshotPlan(stored);
  }

  if (active) {
    const next = active.items.find(
      (item) => item.item_id === active.next_item_id,
    );
    if (!next || next.card_id !== stored.cardId) {
      return null;
    }
    return {
      item: fromSessionItem(next),
      displayKey: stored.displayKey,
      pending: null,
      needsContent: false,
    };
  }

  // The stream is sessionless, so any listed card is still gradeable. Pin the
  // stored card wherever the refetched order puts it: an edit must not move
  // the learner off the card that was edited.
  const match = stream?.items.find((item) => item.card_id === stored.cardId);
  if (!match) {
    return null;
  }
  return {
    item: fromStreamItem(match),
    displayKey: stored.displayKey,
    pending: null,
    needsContent: false,
  };
}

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
  ReviewStreamOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";

import type { AdHocReviewRequest } from "./adHocReview";
import {
  fromSessionItem,
  fromStreamItem,
  type ReviewCardView,
} from "./reviewCard";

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

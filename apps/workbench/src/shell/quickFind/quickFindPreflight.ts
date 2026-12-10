/**
 * Preflight for a Quick Find selection (ADR 0252).
 *
 * Quick Find no longer grades inline. It hands an ID-only guest batch to the
 * target Review pane, but only after this preflight explains who can be served:
 * the target mode's queue supplies eligibility, the other two queues explain a
 * skip, and the browser row or the per-card status probes supply suspension,
 * burial, and existence. Classification itself lives in `shell/guestReview.ts`
 * so the pane and this surface share one definition.
 *
 * A single card resolves through the Standard -> Forced -> Cram ladder; a
 * selection of several cards uses the mode the reviewer chose. Nothing here
 * changes a mode on its own: acting on a skip (a mode offer or Unbury &amp;
 * unsuspend) is an explicit caller action that re-runs the preflight.
 */

import type {
  BrowserRowOut,
  FsrsCardsClient,
  ReviewStreamOut,
} from "@fsrs-cards/api-client";

import { adHocCardScope } from "../adHocReview";
import {
  classifyGuestCards,
  resolveSingleCardMode,
  type GuestBatchMode,
  type GuestCardProbe,
  type GuestMode,
  type GuestSkipReason,
} from "../guestReview";

/** The guest batch cap, shared by Quick Find and the Review pane. */
export const QUICK_FIND_SELECTION_CAP = 100;

export interface QuickFindPreflightRequest {
  cardIds: readonly string[];
  mode: GuestBatchMode;
  /** The card on screen in the target Review pane; always skipped. */
  liveCardId?: string | null;
  /** Search rows for cards that came from the loaded results. */
  rows?: Readonly<Record<string, BrowserRowOut>> | null;
}

export interface QuickFindPreflightSkip {
  cardId: string;
  reason: GuestSkipReason;
}

export interface QuickFindPreflightResult {
  /** The mode Quick Find was asked to use; "auto" for a single card. */
  requestedMode: GuestBatchMode;
  /** The mode to hand off; null when no mode serves a single auto card. */
  mode: GuestMode | null;
  eligible: string[];
  skipped: QuickFindPreflightSkip[];
  /** Cards dropped by the shared 100-card cap. */
  trimmed: number;
}

function uniqueCardIds(cardIds: readonly string[]): string[] {
  return [...new Set(cardIds.filter((cardId) => cardId !== ""))];
}

function queueHas(queue: ReviewStreamOut | null, cardId: string): boolean {
  return queue?.items.some((item) => item.card_id === cardId) ?? false;
}

/**
 * A Forced-only browser row is "not due" rather than "over the limit" unless
 * it is a new card or a due review/learning card the daily limit held back.
 * Review state uses the server's study-day `days_until_due`; do not re-derive
 * the day boundary here.
 */
function rowNotDue(row: BrowserRowOut, now: number): boolean | undefined {
  if (row.state === 0) {
    return false;
  }
  if (row.state === 1 || row.state === 3) {
    return Date.parse(row.due) > now;
  }
  if (row.state === 2) {
    return row.days_until_due > 0;
  }
  return undefined;
}

function contextNotDue(
  item: { due: string } | null,
  context: { state: number; days_until_due: number; due_day: string } | null,
  now: number,
): boolean | undefined {
  if (context === null) {
    return undefined;
  }
  if (context.state === 0) {
    return false;
  }
  if (context.state === 2) {
    return context.days_until_due > 0;
  }
  if (context.state === 1 || context.state === 3) {
    return Date.parse(item?.due ?? context.due_day) > now;
  }
  return undefined;
}

async function buildProbes(
  client: FsrsCardsClient,
  cardIds: readonly string[],
  queues: {
    standard: ReviewStreamOut;
    forced: ReviewStreamOut;
    cram: ReviewStreamOut;
  },
  rows: Readonly<Record<string, BrowserRowOut>> | null,
  liveCardId: string | null,
): Promise<GuestCardProbe[]> {
  const now = Date.now();
  // A browser row already carries suspension and burial. Without one, a card
  // in the Cram queue is active by definition, so only cards outside it need
  // the status probes.
  const needsStatus = cardIds.filter(
    (cardId) => rows?.[cardId] === undefined && !queueHas(queues.cram, cardId),
  );
  const statusEntries = await Promise.all(
    needsStatus.map(async (cardId) => {
      const [suspension, burial] = await Promise.all([
        client.getCardSuspension(cardId).catch(() => null),
        client.getCardBurial(cardId).catch(() => null),
      ]);
      return [
        cardId,
        {
          suspended: suspension?.suspended ?? false,
          buried: burial?.buried ?? false,
        },
      ] as const;
    }),
  );
  const status = new Map(statusEntries);

  // A card absent from every queue and without a search row still counts as
  // present when its read-only content resolves; a rejected read is missing.
  const needsPresence = cardIds.filter(
    (cardId) =>
      rows?.[cardId] === undefined &&
      !queueHas(queues.standard, cardId) &&
      !queueHas(queues.forced, cardId) &&
      !queueHas(queues.cram, cardId),
  );
  const presenceEntries = await Promise.all(
    needsPresence.map(async (cardId) => {
      try {
        await client.getReviewCardContent(cardId);
        return [cardId, true] as const;
      } catch {
        return [cardId, false] as const;
      }
    }),
  );
  const presence = new Map(presenceEntries);

  // Without a row, a card that is Forced-only may be there because it is not
  // due (future learning/review) rather than because a limit held it back. The
  // reschedule context supplies the state and study-day distance; if it fails,
  // leaving notDue unset falls back to "over limit".
  const forcedOnly = cardIds.filter(
    (cardId) =>
      rows?.[cardId] === undefined &&
      queueHas(queues.forced, cardId) &&
      !queueHas(queues.standard, cardId),
  );
  const notDueEntries = await Promise.all(
    forcedOnly.map(async (cardId) => {
      const item =
        queues.forced.items.find((candidate) => candidate.card_id === cardId) ??
        queues.cram.items.find((candidate) => candidate.card_id === cardId) ??
        null;
      const context = await client
        .getCardRescheduleContext(cardId)
        .catch(() => null);
      return [cardId, contextNotDue(item, context, now)] as const;
    }),
  );
  const notDue = new Map(notDueEntries);

  return cardIds.map((cardId): GuestCardProbe => {
    const row = rows?.[cardId];
    const flags = status.get(cardId);
    return {
      cardId,
      inStandard: queueHas(queues.standard, cardId),
      inForced: queueHas(queues.forced, cardId),
      inCram: queueHas(queues.cram, cardId),
      notDue: row ? rowNotDue(row, now) : notDue.get(cardId),
      live: liveCardId !== null && cardId === liveCardId,
      suspended: row ? row.suspended : (flags?.suspended ?? false),
      buried: row ? row.buried : (flags?.buried ?? false),
      present: row ? true : (presence.get(cardId) ?? true),
    };
  });
}

/**
 * Resolve and explain a selection before the handoff.
 *
 * Three queue reads run in parallel. The chosen mode (or the single card's
 * ladder result) decides eligibility; classification keeps the caller's
 * selection order, so the pane can still own the final server order.
 */
export async function buildQuickFindPreflight(
  client: FsrsCardsClient,
  request: QuickFindPreflightRequest,
): Promise<QuickFindPreflightResult> {
  const uniqueIds = uniqueCardIds(request.cardIds);
  const cardIds = uniqueIds.slice(0, QUICK_FIND_SELECTION_CAP);
  const trimmed = uniqueIds.length - cardIds.length;
  if (cardIds.length === 0) {
    return {
      requestedMode: request.mode,
      mode: request.mode === "auto" ? null : request.mode,
      eligible: [],
      skipped: [],
      trimmed,
    };
  }

  const scope = adHocCardScope(cardIds);
  const [standard, forced, cram] = await Promise.all([
    client.getAdHocReviewQueue({ mode: "standard", scope }),
    client.getAdHocReviewQueue({ mode: "forced", scope }),
    client.getAdHocReviewQueue({ mode: "cram", scope }),
  ]);
  const probes = await buildProbes(
    client,
    cardIds,
    { standard, forced, cram },
    request.rows ?? null,
    request.liveCardId ?? null,
  );

  const singleAuto = request.mode === "auto" && probes.length === 1;
  const probe = singleAuto ? (probes[0] ?? null) : null;
  const resolved =
    probe === null
      ? null
      : resolveSingleCardMode({
          standard: probe.inStandard,
          forced: probe.inForced,
          cram: probe.inCram,
        });
  // A selection of several cards never resolves implicitly; Standard is only
  // the starting offer and the reviewer must switch modes explicitly.
  const mode: GuestMode | null = singleAuto
    ? resolved
    : request.mode === "auto"
      ? "standard"
      : request.mode;
  // Blocked single cards still need a reason, and Cram's "anything active"
  // boundary is the widest, so it can classify their skips without implying
  // that Cram would serve them.
  const classification = classifyGuestCards(probes, mode ?? "cram");
  return {
    requestedMode: request.mode,
    mode,
    eligible: classification.eligible,
    skipped: classification.skipped,
    trimmed,
  };
}

/**
 * Unbury and unsuspend the blocked cards, then let the caller re-run the
 * preflight (the handles are read again, so a second run sees the new state).
 */
export async function unblockQuickFindCards(
  client: FsrsCardsClient,
  cardIds: readonly string[],
): Promise<void> {
  await Promise.all(
    uniqueCardIds(cardIds).map(async (cardId) => {
      const [suspension, burial] = await Promise.all([
        client.getCardSuspension(cardId).catch(() => null),
        client.getCardBurial(cardId).catch(() => null),
      ]);
      const writes: Promise<void>[] = [];
      if (suspension?.suspended) {
        writes.push(client.unsuspendCard(cardId));
      }
      if (burial?.buried) {
        writes.push(client.unburyCard(cardId));
      }
      await Promise.all(writes);
    }),
  );
}

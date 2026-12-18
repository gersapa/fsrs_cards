/**
 * Keep the graded-card trail in step with stored note edits.
 *
 * A trail entry is a snapshot of the card as it was rendered when graded, so
 * a note saved in the Notes editor (which replaces the Review pane and unmounts
 * its subscribers) leaves the snapshot stale. These helpers fetch the fresh
 * rendered content through the read-only card-content endpoint and replace
 * only the content of the matching entries; the recorded grade and inputs
 * stay untouched.
 */

import type { FsrsCardsClient } from "@fsrs-cards/api-client";

import {
  refreshHistoryEntryContent,
  type ReviewHistoryEntry,
} from "./reviewPeek";
import { getReviewTrailSnapshot, writeReviewTrail } from "./reviewTrailStore";

export type TrailRefreshClient = Pick<
  FsrsCardsClient,
  "getReviewCardContent"
>;

const latestRequestByNote = new Map<string, number>();
let requestSequence = 0;

/** Test helper: forget in-flight note refreshes. */
export function resetReviewTrailRefreshes(): void {
  latestRequestByNote.clear();
}

/**
 * Reload the rendered content of every trail entry belonging to a note.
 * A newer save for the same note supersedes an older request still in flight,
 * and a failure keeps the snapshot rather than clearing it.
 */
export async function refreshReviewTrailForNote(
  client: TrailRefreshClient,
  noteId: string,
): Promise<void> {
  const cardIds = new Set<string>();
  for (const entry of getReviewTrailSnapshot()) {
    if (entry.card.content.note_id === noteId) {
      cardIds.add(entry.card.cardId);
    }
  }
  if (cardIds.size === 0) {
    return;
  }
  const token = ++requestSequence;
  latestRequestByNote.set(noteId, token);
  const fetched = await Promise.all(
    [...cardIds].map(async (cardId) => {
      try {
        const content = await client.getReviewCardContent(cardId);
        return [cardId, content] as const;
      } catch {
        return null;
      }
    }),
  );
  if (latestRequestByNote.get(noteId) !== token) {
    return;
  }
  latestRequestByNote.delete(noteId);
  const contentByCard = new Map(
    fetched.filter(
      (item): item is readonly [string, ReviewHistoryEntry["card"]["content"]] =>
        item !== null,
    ),
  );
  if (contentByCard.size === 0) {
    return;
  }
  let changed = false;
  const next = getReviewTrailSnapshot().map((entry) => {
    if (entry.card.content.note_id !== noteId) {
      return entry;
    }
    const content = contentByCard.get(entry.card.cardId);
    if (!content) {
      return entry;
    }
    changed = true;
    return refreshHistoryEntryContent(entry, content);
  });
  if (changed) {
    writeReviewTrail(next);
  }
}

/** Replace one card's rendered content in the trail without a round trip. */
export function replaceReviewTrailCardContent(
  cardId: string,
  content: ReviewHistoryEntry["card"]["content"],
): void {
  let changed = false;
  const next = getReviewTrailSnapshot().map((entry) => {
    if (entry.card.cardId !== cardId) {
      return entry;
    }
    changed = true;
    return refreshHistoryEntryContent(entry, content);
  });
  if (changed) {
    writeReviewTrail(next);
  }
}

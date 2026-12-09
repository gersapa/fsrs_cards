/**
 * Which card each Review pane is showing.
 *
 * Quick Find may grade a card that is not on screen, but never the one the
 * reviewer is already looking at: that grade would advance the live card out
 * from under the repetition. Panels publish their current card id here so the
 * shell-owned overlay can make that check without reaching into a panel.
 */

const liveCards = new Map<string, string | null>();

export function setReviewLiveCard(
  panelId: string,
  cardId: string | null,
): void {
  if (cardId === null) {
    liveCards.delete(panelId);
    return;
  }
  liveCards.set(panelId, cardId);
}

/** The card on screen in a Review pane, or null when it shows none. */
export function getReviewLiveCard(panelId: string): string | null {
  return liveCards.get(panelId) ?? null;
}

export function isReviewLiveCard(panelId: string, cardId: string): boolean {
  return getReviewLiveCard(panelId) === cardId;
}

/** Test helper: forget every published live card. */
export function resetReviewLiveCards(): void {
  liveCards.clear();
}

import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { dismissReviewSummary } from "./support/review";
import {
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

async function openDeckInBrowse(page: import("@playwright/test").Page, deck: string) {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deck}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(1);
  return browse;
}

test("ad-hoc review leaves a running session active", async ({
  page,
  request,
}) => {
  const deck = `AdHoc-${Date.now()}`;
  const deckId = await createDeck(request, deck);
  await createCard(request, deckId, "Ad hoc card");
  await endAllSessions(request);
  const sessionId = await startSession(request, deckId);

  try {
    const browse = await openDeckInBrowse(page, deck);
    const row = browse.locator("tbody tr").first();
    await row.click();
    await row.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Card actions" });
    await menu.getByRole("menuitem", { name: "Review" }).click();
    await menu.getByRole("menuitem", { name: "Standard" }).click();

    const review = page.getByTestId("review-panel");
    await expect(review.getByTestId("review-adhoc-mode")).toContainText(
      "Ad-hoc review",
    );
    const active = (await (await request.get(`/v1/sessions/active`)).json()) as {
      session?: { session_id: string; status: string };
    };
    expect(active.session?.session_id).toBe(sessionId);
    expect(active.session?.status).toBe("active");

    await review.getByRole("button", { name: "Exit" }).click();
    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
  } finally {
    await endAllSessions(request);
  }
});

test("Cram schedules the first grade and repeats as practice", async ({
  page,
  request,
}) => {
  const deck = `Cram-${Date.now()}`;
  const deckId = await createDeck(request, deck);
  const cardId = await createCard(request, deckId, "Cram card");
  await endAllSessions(request);

  try {
    const browse = await openDeckInBrowse(page, deck);
    const row = browse.locator("tbody tr").first();
    await row.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Card actions" });
    await menu.getByRole("menuitem", { name: "Review" }).click();
    await menu.getByRole("menuitem", { name: "Cram (practice)" }).click();

    const review = page.getByTestId("review-panel");
    await expect(review.getByTestId("review-adhoc-mode")).toContainText("Cram");
    await dismissReviewSummary(page);
    await review.getByRole("button", { name: "Show answer" }).click();
    await review.getByRole("button", { name: /Good/ }).click();

    await expect
      .poll(async () => {
        const history = await request.get(`/v1/cards/${cardId}/history`);
        return ((await history.json()) as unknown[]).length;
      })
      .toBe(1);

    // The one-card queue is complete; another pass is practice-only.
    await review.getByRole("button", { name: "Cram again" }).click();
    await dismissReviewSummary(page);
    await review.getByRole("button", { name: "Show answer" }).click();
    await review.getByRole("button", { name: /Good/ }).click();
    await expect
      .poll(async () => {
        const history = await request.get(`/v1/cards/${cardId}/history`);
        return ((await history.json()) as unknown[]).length;
      })
      .toBe(1);
  } finally {
    await endAllSessions(request);
  }
});

import { expect, test, type Locator, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { dismissReviewSummary } from "./support/review";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 200 }),
    );
  });
});

async function openBrowse(page: Page): Promise<Locator> {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  return browse;
}

test("a tree row reviews its own set through the Review submenu", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const tag = `tree-review-${stamp}`;
  const front = `Tree review card ${stamp}`;
  const deck = ((await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>)[0]!;
  const created = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Answer" },
      tags: [tag],
    },
  });
  expect(created.ok()).toBeTruthy();
  const cardId = ((await created.json()) as {
    cards: Array<{ card_id: string }>;
  }).cards[0]!.card_id;

  const browse = await openBrowse(page);
  const filters = browse.getByLabel("Browse filters");
  const expandTags = filters.getByRole("button", {
    name: "Expand Tags section",
  });
  if (await expandTags.isVisible()) {
    await expandTags.click();
  }
  const tagRow = filters
    .getByRole("button", { name: new RegExp(tag) })
    .first();
  await expect(tagRow).toBeVisible();

  // The tree menu is keyboard reachable and offers the same submenu.
  const menu = page.getByTestId("browse-filter-menu");
  const submenu = page.getByTestId("browse-filter-review-submenu");
  await tagRow.focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(
    submenu.getByRole("menuitem", { name: "Standard" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(submenu.getByRole("menuitem", { name: "Forced" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(submenu).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Review" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await tagRow.click({ button: "right" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Review" }).click();
  await expect(submenu).toBeVisible();
  await submenu.getByRole("menuitem", { name: "Forced" }).click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(
    "Forced review",
  );
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(tag);
  await dismissReviewSummary(page);
  await expect(review.getByText(front).first()).toBeVisible();
  // Other tests in this worker may have sessions; only this card and tag must
  // stay outside the session store.
  const sessions = (await (await request.get("/v1/sessions")).json()) as Array<{
    scope?: { card_ids?: string[]; tag?: string | null };
  }>;
  expect(
    sessions.some(
      (session) =>
        session.scope?.tag === tag ||
        session.scope?.card_ids?.includes(cardId) === true,
    ),
  ).toBe(false);
});

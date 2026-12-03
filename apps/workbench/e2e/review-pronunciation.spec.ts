import type { Locator } from "@playwright/test";

import { expect, test, type APIRequestContext, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { dismissReviewSummary } from "./support/review";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

async function enablePronunciation(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings).toBeVisible();
  // The helper preference is profile-local; turning it on through Settings
  // exercises the same store Review reads.
  const enabled = settings.getByTestId("pronunciation-enabled");
  await expect(enabled).toBeVisible();
  if (!(await enabled.isChecked())) {
    await enabled.check();
  }
  await expect(enabled).toBeChecked();
}

async function openCard(
  page: Page,
  request: APIRequestContext,
): Promise<Locator> {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Pronunciation deck ${stamp}`);
  await createCard(request, deckId, `Pronunciation card ${stamp}`);
  await startSession(request, deckId);

  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
}

/** Select the card's front text the way a reviewer drags over it. */
async function selectFrontText(page: Page): Promise<void> {
  await page.evaluate(() => {
    const side = document.querySelector('[data-card-side="front"]');
    if (side === null) {
      throw new Error("card front is not rendered");
    }
    const walker = document.createTreeWalker(side, NodeFilter.SHOW_TEXT);
    let text: Text | null = null;
    while (walker.nextNode()) {
      const candidate = walker.currentNode;
      if (candidate instanceof Text && candidate.data.trim().length > 0) {
        text = candidate;
        break;
      }
    }
    if (text === null) {
      throw new Error("card front has no text");
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
}

/** Open the Pronounce menu from the current selection and check its layer. */
async function expectPronounceMenuOnTop(page: Page): Promise<void> {
  await selectFrontText(page);
  await page
    .locator('[data-card-side="front"]')
    .first()
    .dispatchEvent("contextmenu", { button: 2, clientX: 40, clientY: 40 });
  const menu = page.getByTestId("review-pronounce-menu");
  await expect(menu).toBeVisible();
  // `toBeVisible` ignores occlusion: the menu can be rendered behind the
  // Focus/Theater surface. Hit-test its own center instead.
  const onTop = await menu.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const top = element.ownerDocument.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return top !== null && element.contains(top);
  });
  expect(onTop).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
}

async function setPresentation(
  page: Page,
  review: Locator,
  mode: "normal" | "focus" | "theater",
): Promise<void> {
  const current = await review.getAttribute("data-review-presentation");
  if (current === mode) {
    return;
  }
  // The header toggles switch straight back to normal; Escape spends its first
  // presses backing out of the card, so it cannot target a mode directly.
  if (current === "focus" || current === "theater") {
    await review.getByTestId(`review-${current}-mode`).click();
    await expect(review).toHaveAttribute("data-review-presentation", "normal");
  }
  if (mode !== "normal") {
    await review.getByTestId(`review-${mode}-mode`).click();
    await expect(review).toHaveAttribute("data-review-presentation", mode);
  }
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

test("the Pronounce menu stays above every Review presentation", async ({
  page,
  request,
}) => {
  await enablePronunciation(page);
  const review = await openCard(page, request);

  await expectPronounceMenuOnTop(page);

  await setPresentation(page, review, "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  // Activating the pane can reopen the pre-flight summary; dismiss it before
  // selecting card text.
  await dismissReviewSummary(page);
  await expectPronounceMenuOnTop(page);

  await setPresentation(page, review, "normal");
  await setPresentation(page, review, "focus");
  await dismissReviewSummary(page);
  await expectPronounceMenuOnTop(page);

  await setPresentation(page, review, "normal");
});

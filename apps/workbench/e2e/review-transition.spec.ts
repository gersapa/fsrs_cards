import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";
import { openOverviewFromDecksMenu } from "./support/activity";
import { dismissReviewSummary } from "./support/review";

async function endActiveSession(request: APIRequestContext): Promise<void> {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string };
  } | null;
  if (active) {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function createCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
  back: string,
): Promise<void> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back },
    },
  });
  expect(created.ok()).toBeTruthy();
}

async function openDeckReview(page: Page, deckName: string): Promise<void> {
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);
}

/**
 * The graded question must not reappear without its answer while the next card
 * loads. That intermediate frame was the visible flicker fixed in PERF-01.
 */
test("the graded front never reappears without its answer", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Audit transition ${suffix}`;
  const firstFront = `Audit first ${suffix}`;
  const secondFront = `Audit second ${suffix}`;
  const firstAnswer = `First answer ${suffix}`;
  const secondAnswer = `Second answer ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, firstFront, firstAnswer);
  await createCard(request, deckId, secondFront, secondAnswer);

  await page.goto("/");
  await openDeckReview(page, deckName);

  const review = page.getByTestId("review-panel");
  await expect(
    review.getByText(firstFront).or(review.getByText(secondFront)),
  ).toBeVisible();

  const firstIsShown = await review.getByText(firstFront).isVisible();
  const shownFront = firstIsShown ? firstFront : secondFront;
  const shownAnswer = firstIsShown ? firstAnswer : secondAnswer;
  const nextFront = firstIsShown ? secondFront : firstFront;

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(shownAnswer)).toBeVisible();

  await page.evaluate(() => {
    const audit = window as unknown as {
      __auditSamples: string[];
      __auditStop?: boolean;
    };
    audit.__auditSamples = [];
    let last = "";
    const tick = () => {
      const card = document.querySelector("article.card");
      const text = card ? (card as HTMLElement).innerText : "";
      if (text !== last) {
        audit.__auditSamples.push(text);
        last = text;
      }
      if (!audit.__auditStop) {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });

  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByText(nextFront)).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    (window as unknown as { __auditStop?: boolean }).__auditStop = true;
  });

  const samples = await page.evaluate(
    () =>
      (window as unknown as { __auditSamples?: string[] }).__auditSamples ?? [],
  );
  const withoutAnswer = samples.filter(
    (text) => text.includes(shownFront) && !text.includes(shownAnswer),
  );
  expect(samples.length).toBeGreaterThan(0);
  expect(withoutAnswer).toEqual([]);
});

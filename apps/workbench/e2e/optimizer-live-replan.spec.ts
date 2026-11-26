import { expect, test, type Page } from "./fixtures/test";

import { dismissReviewSummary } from "./support/review";

const PLAN_ID = "11111111-1111-1111-1111-111111111111";
const SESSION_ID = "22222222-2222-2222-2222-222222222222";
const FIRST_CARD = "66666666-6666-6666-6666-666666666666";
const SECOND_CARD = "77777777-7777-7777-7777-777777777777";
const NEW_CARD = "88888888-8888-8888-8888-888888888888";

function plan() {
  const now = new Date().toISOString();
  return {
    plan_id: PLAN_ID,
    status: "feasible",
    stale: false,
    next_action: { card_id: FIRST_CARD, plan_order: 1, estimated_marginal_gain: 0.1 },
    budget: {
      study_date: "2026-11-24",
      attempts_used: 0,
      attempts_allowed: 10,
      remaining: 10,
      completed_reviews: 0,
    },
    created_at: now,
  };
}

function sessionState({
  question,
  itemId,
  attemptsUsed = 0,
  attemptsSinceReplan = 0,
  queueRevision = 0,
  status = "active",
}: {
  question: string;
  itemId: string;
  attemptsUsed?: number;
  attemptsSinceReplan?: number;
  queueRevision?: number;
  status?: string;
}) {
  const now = new Date().toISOString();
  return {
    session: {
      session_id: SESSION_ID,
      mode: "optimizer",
      status,
      allow_ahead: false,
      seed: 1,
      target_count: null,
      coverage: { cards: 1 },
      scope: {},
      settings: {},
      optimizer_budget: {
        plan_id: PLAN_ID,
        study_day: "2026-11-24",
        attempt_cap: 10,
        attempts_used: attemptsUsed,
        remaining: Math.max(0, 10 - attemptsUsed),
        queue_plan_id: PLAN_ID,
        queue_plan_created_at: now,
        queue_revision: queueRevision,
        attempts_since_replan: attemptsSinceReplan,
      },
      queue_as_of: now,
      created_at: now,
      updated_at: now,
      ended_at: null,
      ended_reason: null,
      deleted_at: null,
    },
    counts: { planned: 1, reviewed: attemptsUsed, skipped: 0, remaining: 1 },
    items: [
      {
        item_id: itemId,
        card_id: itemId,
        preset_id: "55555555-5555-5555-5555-555555555555",
        ordinal: 0,
        source_kind: "optimizer",
        status: "planned",
        importance_tier: "c",
        importance_value: 2.0,
        state: 2,
        due: now,
        reps: 1,
        lapses: 0,
        stability: 1,
        difficulty: 5,
        original_due: now,
        content: {
          card_definition_id: itemId,
          note_id: itemId,
          note_type: "basic",
          note_type_name: "Basic",
          template: "card",
          template_name: "Card",
          kind: "basic",
          answer_mode: null,
          allows_multiple_correct: false,
          multiple_correct_answers: false,
          question,
          answer: "Answer",
          options: [],
          css: "",
          front_segments: [],
          answer_segments: [],
          occlusion: null,
        },
      },
    ],
    next_item_id: itemId,
  };
}

async function openDecks(page: Page) {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  await expect(page.getByTestId("contextual-sidebar")).toBeVisible();
}

test("refreshes the exam queue in place after the interval", async ({ page }) => {
  let started = false;
  let replanned = false;

  await page.route("**/v1/exam-plans/latest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(plan()),
    });
  });
  await page.route("**/v1/sessions/active", async (route) => {
    const body = !started
      ? null
      : replanned
        ? sessionState({
            question: "Refreshed card",
            itemId: NEW_CARD,
            attemptsUsed: 1,
            attemptsSinceReplan: 0,
            queueRevision: 1,
          })
        : sessionState({ question: "First card", itemId: FIRST_CARD });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await page.route("**/v1/sessions", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    started = true;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(
        sessionState({ question: "First card", itemId: FIRST_CARD }),
      ),
    });
  });
  await page.route(`**/v1/sessions/${SESSION_ID}/optimizer-replan`, async (route) => {
    replanned = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        outcome: "replanned",
        reason: null,
        session: sessionState({
          question: "Refreshed card",
          itemId: NEW_CARD,
          attemptsUsed: 1,
          attemptsSinceReplan: 0,
          queueRevision: 1,
        }),
      }),
    });
  });
  await page.route("**/v1/reviews", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        card: {},
        review: { log_id: "99999999-9999-9999-9999-999999999999" },
        session: sessionState({
          question: "First card",
          itemId: FIRST_CARD,
          attemptsUsed: 1,
          attemptsSinceReplan: 1,
          queueRevision: 0,
        }),
      }),
    });
  });

  await openDecks(page);
  await page.evaluate(() => {
    const key = "fsrs-cards.optimizer.live-replan.v1";
    const value = JSON.stringify({ enabled: true, attemptInterval: 1 });
    localStorage.setItem(key, value);
    const profileKey = Object.keys(localStorage).find(
      (item) =>
        item.startsWith("fsrs-cards.profile.") && item.includes(".fsrs-cards."),
    );
    if (profileKey) {
      const prefix = profileKey.slice(
        0,
        profileKey.indexOf(".fsrs-cards.") + 1,
      );
      localStorage.setItem(prefix + key, value);
    }
  });
  await page.getByTestId("study-mode-button").click();
  const exam = page.getByTestId("study-mode-exam");
  await expect(exam).toBeEnabled();
  await exam.click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible({ timeout: 30_000 });
  await dismissReviewSummary(page);

  await expect(review.getByText("First card")).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();

  await expect.poll(() => replanned).toBe(true);
  await expect(review.getByText("Refreshed card")).toBeVisible({
    timeout: 15_000,
  });
});

import { expect, test, type Page } from "./fixtures/test";

import { dismissReviewSummary } from "./support/review";

const TODAY = "2026-11-23";
const PLAN_ID = "11111111-1111-1111-1111-111111111111";
const SESSION_ID = "22222222-2222-2222-2222-222222222222";
const NEW_SESSION_ID = "33333333-3333-3333-3333-333333333333";
const OLD_CARD = "66666666-6666-6666-6666-666666666666";
const NEW_CARD = "77777777-7777-7777-7777-777777777777";

function plan() {
  return {
    plan_id: PLAN_ID,
    status: "feasible",
    stale: false,
    next_action: {
      card_id: "44444444-4444-4444-4444-444444444444",
      plan_order: 1,
      estimated_marginal_gain: 0.1,
      due_at: null,
    },
    budget: {
      study_date: TODAY,
      attempts_used: 0,
      attempts_allowed: 10,
      remaining: 10,
      completed_reviews: 0,
    },
  };
}

function sessionState({
  sessionId,
  items,
}: {
  sessionId: string;
  items: Array<{ itemId: string; question: string }>;
}) {
  const now = new Date().toISOString();
  return {
    session: {
      session_id: sessionId,
      mode: "optimizer",
      status: "active",
      allow_ahead: false,
      seed: 1,
      target_count: null,
      coverage: { cards: items.length },
      scope: {},
      settings: {},
      optimizer_budget: {
        plan_id: PLAN_ID,
        study_day: TODAY,
        attempt_cap: 10,
        attempts_used: 0,
        remaining: 10,
      },
      queue_as_of: now,
      created_at: now,
      updated_at: now,
      ended_at: null,
      ended_reason: null,
      deleted_at: null,
    },
    counts: {
      planned: items.length,
      reviewed: 0,
      skipped: 0,
      remaining: items.length,
    },
    items: items.map((item, ordinal) => ({
      item_id: item.itemId,
      card_id: item.itemId,
      preset_id: "55555555-5555-5555-5555-555555555555",
      ordinal,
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
        card_definition_id: item.itemId,
        note_id: item.itemId,
        note_type: "basic",
        note_type_name: "Basic",
        template: "card",
        template_name: "Card",
        kind: "basic",
        answer_mode: null,
        allows_multiple_correct: false,
        multiple_correct_answers: false,
        question: item.question,
        answer: "",
        options: [],
        css: "",
        front_segments: [],
        answer_segments: [],
        occlusion: null,
      },
    })),
    next_item_id: items[0]?.itemId ?? null,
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

test("rolls an expired optimizer session over automatically when enabled", async ({
  page,
}) => {
  let ended = false;
  let started = false;
  let endReason: string | null = null;
  const starts: Array<Record<string, unknown>> = [];

  await page.route("**/v1/exam-plans/latest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(plan()),
    });
  });
  await page.route("**/v1/sessions/active", async (route) => {
    const body =
      ended && !started
        ? null
        : sessionState({
            sessionId: started ? NEW_SESSION_ID : SESSION_ID,
            items: [
              {
                itemId: started ? NEW_CARD : OLD_CARD,
                question: started ? "Today card" : "Yesterday card",
              },
            ],
          });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await page.route(`**/v1/sessions/${SESSION_ID}/end`, async (route) => {
    const body = JSON.parse(
      route.request().postData() ?? "{}",
    ) as { reason?: string };
    endReason = body.reason ?? null;
    ended = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        sessionState({
          sessionId: SESSION_ID,
          items: [{ itemId: OLD_CARD, question: "Yesterday card" }],
        }),
      ),
    });
  });
  await page.route("**/v1/sessions", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    starts.push(
      JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>,
    );
    started = true;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(
        sessionState({
          sessionId: NEW_SESSION_ID,
          items: [{ itemId: NEW_CARD, question: "Today card" }],
        }),
      ),
    });
  });

  await openDecks(page);
  await page.getByTestId("study-mode-button").click();
  const exam = page.getByTestId("study-mode-exam");
  await expect(exam).toBeEnabled();
  await exam.click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible({ timeout: 30_000 });
  await dismissReviewSummary(page);

  await page.evaluate(() => {
    const key = "fsrs-cards.optimizer.auto-rollover.v1";
    localStorage.setItem(key, "true");
    const profileKey = Object.keys(localStorage).find(
      (item) =>
        item.startsWith("fsrs-cards.profile.") && item.includes(".fsrs-cards."),
    );
    if (profileKey) {
      const prefix = profileKey.slice(
        0,
        profileKey.indexOf(".fsrs-cards.") + 1,
      );
      localStorage.setItem(prefix + key, "true");
    }
  });

  await page.route("**/v1/reviews", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "optimizer_session_expired",
          message: "The study day changed.",
          details: null,
        },
      }),
    });
  });

  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();

  await expect.poll(() => endReason).toBe("optimizer_rollover");
  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]?.optimizer).toBe(true);
});

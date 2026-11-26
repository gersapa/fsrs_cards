import { expect, test, type Page } from "./fixtures/test";

async function openDecks(page: Page) {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar).toBeVisible();
  return sidebar;
}

const TODAY = "2026-11-23";
const YESTERDAY = "2026-11-22";
const PLAN_ID = "11111111-1111-1111-1111-111111111111";
const SESSION_ID = "22222222-2222-2222-2222-222222222222";
const NEW_SESSION_ID = "33333333-3333-3333-3333-333333333333";

function plan(stale: boolean) {
  return {
    plan_id: PLAN_ID,
    status: "feasible",
    stale,
    next_action: stale
      ? null
      : {
          card_id: "44444444-4444-4444-4444-444444444444",
          plan_order: 1,
          estimated_marginal_gain: 0.1,
          due_at: null,
        },
    budget: {
      study_date: TODAY,
      attempts_used: 2,
      attempts_allowed: 10,
      remaining: 8,
      completed_reviews: 2,
    },
  };
}

function sessionState({
  sessionId,
  mode,
  studyDay,
  attemptsUsed,
  items,
}: {
  sessionId: string;
  mode: "normal" | "optimizer";
  studyDay?: string;
  attemptsUsed?: number;
  items?: Array<{ itemId: string; question: string }>;
}) {
  const now = new Date().toISOString();
  return {
    session: {
      session_id: sessionId,
      mode,
      status: "active",
      allow_ahead: false,
      seed: 1,
      target_count: null,
      coverage:
        mode === "normal"
          ? { optimizer_fallback: "plan_not_actionable" }
          : { cards: items?.length ?? 0 },
      scope: {},
      settings: {},
      optimizer_budget:
        mode === "optimizer"
          ? {
              plan_id: PLAN_ID,
              study_day: studyDay ?? TODAY,
              attempt_cap: 10,
              attempts_used: attemptsUsed ?? 0,
              remaining: Math.max(0, 10 - (attemptsUsed ?? 0)),
            }
          : null,
      queue_as_of: now,
      created_at: now,
      updated_at: now,
      ended_at: null,
      ended_reason: null,
      deleted_at: null,
    },
    counts: {
      planned: items?.length ?? 0,
      reviewed: 0,
      skipped: 0,
      remaining: items?.length ?? 0,
    },
    items: (items ?? []).map((item, ordinal) => ({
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
    next_item_id: items?.[0]?.itemId ?? null,
  };
}

async function openStudyMenu(page: Page) {
  const sidebar = await openDecks(page);
  await page.getByTestId("study-mode-button").click();
  return { sidebar, menu: sidebar.getByTestId("study-mode-menu") };
}

test("a stale plan refreshes once and falls back with a typed reason", async ({
  page,
}) => {
  let replans = 0;
  const starts: Array<Record<string, unknown>> = [];

  await page.route("**/v1/exam-plans/latest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(plan(replans === 0)),
    });
  });
  await page.route("**/v1/exam-plans/*/rolling-replan", async (route) => {
    replans += 1;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(plan(false)),
    });
  });
  await page.route("**/v1/sessions/active", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "null",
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
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(
        sessionState({ sessionId: SESSION_ID, mode: "normal" }),
      ),
    });
  });

  const { menu } = await openStudyMenu(page);
  await expect(menu).toContainText("refreshes it once");
  await menu.getByTestId("study-mode-exam").click();

  await expect.poll(() => replans).toBe(1);
  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]?.optimizer).toBe(true);
  // The stubbed fallback session is normal, so the mode returns to SRS.
  await expect(page.getByTestId("study-mode-button")).toContainText(
    "SRS optimized",
  );
});

test("a new study day rolls the optimizer session over once", async ({
  page,
}) => {
  let ended = false;
  let endReason: string | null = null;
  const starts: Array<Record<string, unknown>> = [];

  await page.route("**/v1/exam-plans/latest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(plan(false)),
    });
  });
  await page.route("**/v1/sessions/active", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ended
          ? null
          : sessionState({
              sessionId: SESSION_ID,
              mode: "optimizer",
              studyDay: YESTERDAY,
              attemptsUsed: 1,
              items: [{ itemId: "old-card", question: "Yesterday card" }],
            }),
      ),
    });
  });
  await page.route(`**/v1/sessions/${SESSION_ID}/end`, async (route) => {
    const body = JSON.parse(
      route.request().postData() ?? "{}",
    ) as { reason?: string };
    endReason = body.reason ?? null;
    ended = true;
    const state = sessionState({
      sessionId: SESSION_ID,
      mode: "optimizer",
      studyDay: YESTERDAY,
      attemptsUsed: 1,
      items: [{ itemId: "old-card", question: "Yesterday card" }],
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(state),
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
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(
        sessionState({
          sessionId: NEW_SESSION_ID,
          mode: "optimizer",
          studyDay: TODAY,
          attemptsUsed: 2,
          items: [
            { itemId: "next-card-1", question: "Today card one" },
            { itemId: "next-card-2", question: "Today card two" },
          ],
        }),
      ),
    });
  });

  const { menu } = await openStudyMenu(page);
  const budget = menu.getByTestId("optimizer-session-budget");
  await expect(budget).toBeVisible();
  await expect(budget).toContainText("Attempts 1 / 10");
  await expect(budget).toContainText("Yesterday card");

  await menu.getByTestId("study-mode-exam").click();

  await expect.poll(() => endReason).toBe("optimizer_rollover");
  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]?.optimizer).toBe(true);
  await expect(page.getByTestId("study-mode-button")).toContainText(
    "Exam optimized",
  );
  await expect(page.getByTestId("study-mode-budget")).toContainText("2/10");
});

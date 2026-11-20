import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { raiseDailyLimits } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


// The Browser editor open flag is a shared account setting; a previous spec may
// have left the pane open, which hides the Browse selection bar.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

// Specs share one temporary library and session state; a previous spec can
// leave an active set behind, which makes Study Now refuse silently.
async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
  if (active?.session?.status === "active") {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

test("an exam plan is created, replanned, and resolved when stale", async ({
  page,
  request,
}) => {  const decksResponse = await request.get(`/v1/decks`);
  const decks = (await decksResponse.json()) as Array<{ preset_id: string }>;
  const presetId = decks[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the planning E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Plan deck ${suffix}`;
  const planLabel = `Plan ${suffix}`;
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  for (let index = 0; index < 3; index += 1) {
    const note = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front: `Plan card ${index} ${suffix}`, back: "A" },
      },
    });
    expect(note.ok()).toBeTruthy();
  }

  await page.goto("/");
  await openActivityPanel(page, "Planner", "Planner");
  const planner = page.getByTestId("planner-panel");
  await expect(planner).toBeVisible();
  await expect(
    planner.getByRole("button", { name: "Help for Exam planner" }),
  ).toBeVisible();
  await planner.getByLabel(deckName).check();
  await planner.getByLabel("Label").fill(planLabel);
  await planner.getByLabel("Days available").fill("7");
  await planner.getByLabel("Blackout days").fill("2");
  await planner.getByRole("button", { name: "Create plan" }).click();
  await expect(planner.getByText(planLabel)).toBeVisible();
  await expect(planner.getByText(/Window .* · 7 day\(s\)/)).toBeVisible();
  await expect(planner.getByRole("heading", { name: "Version 1" })).toBeVisible();
  await expect(planner.getByText("Expected recall")).toBeVisible();
  await expect(
    planner.getByRole("button", { name: "Replan", exact: true }),
  ).toBeVisible();

  await planner.getByRole("button", { name: "Replan", exact: true }).click();
  await expect(planner.getByRole("heading", { name: "Version 2" })).toBeVisible();

  const session = await request.post(`/v1/sessions`, {
    data: {
      filtered: true,
      scope: { deck_ids: [deck.deck_id], include_new: true },
      settings: { randomization_mode: "off" },
      seed: 21,
    },
  });
  expect(session.ok()).toBeTruthy();
  const state = (await session.json()) as {
    session: { session_id: string };
    items: Array<{ card_id: string }>;
  };
  const review = await request.post(`/v1/reviews`, {
    data: {
      session_id: state.session.session_id,
      card_id: state.items[0]?.card_id,
      rating: 3,
    },
  });
  expect(review.ok()).toBeTruthy();

  await page.reload();
  await expect(planner.getByText("Plan needs a decision")).toBeVisible();
  await planner.getByRole("button", { name: "Continue with current plan" }).click();
  await expect(planner.getByText("Chosen: continue with the current plan.")).toBeVisible();
});

test("the planner syncs start date and days available", async ({ page, request }) => {
  await page.goto("/");
  await openActivityPanel(page, "Planner", "Planner");
  const planner = page.getByTestId("planner-panel");
  await expect(planner).toBeVisible();
  // Wait for settings and the initial window so later edits are not raced by it.
  await expect(planner.getByText(/Study timezone/)).toBeVisible();

  const targetInput = planner.getByLabel("Target date/time");
  const daysInput = planner.getByLabel("Days available");
  const startInput = planner.getByLabel("Start date");
  const blackoutInput = planner.getByLabel("Blackout days");
  await expect(startInput).not.toHaveValue("");

  await targetInput.fill("2027-06-15T09:00");
  const targetAt = await targetInput.evaluate((element) =>
    new Date((element as HTMLInputElement).value).toISOString(),
  );

  const preview10Response = await request.post(
    `/v1/plans/window`,
    { data: { target_at: targetAt, available_days: 10 } },
  );
  expect(preview10Response.ok()).toBeTruthy();
  const preview10 = (await preview10Response.json()) as {
    target_day: string;
    start_day: string;
    available_days: number;
  };

  await expect(daysInput).toHaveAttribute("type", "number");
  await expect(blackoutInput).toHaveAttribute("type", "number");
  // The default window can already be 10 days; clear first so the fill is a change.
  await daysInput.fill("");
  const daysResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/v1/plans/window") &&
      (response.request().postData() ?? "").includes('"available_days":10'),
    { timeout: 15_000 },
  );
  await daysInput.fill("10");
  await daysResponse;
  await expect(startInput).toHaveValue(preview10.start_day);
  await expect(blackoutInput).toHaveAttribute("max", "9");
  await expect(
    planner.getByText(`Exam study day: ${preview10.target_day}`),
  ).toBeVisible();

  const preview3Response = await request.post(
    `/v1/plans/window`,
    { data: { target_at: targetAt, available_days: 3 } },
  );
  expect(preview3Response.ok()).toBeTruthy();
  const preview3 = (await preview3Response.json()) as { start_day: string };

  const startResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/v1/plans/window") &&
      (response.request().postData() ?? "").includes(
        `"start_day":"${preview3.start_day}"`,
      ),
    { timeout: 15_000 },
  );
  await startInput.fill(preview3.start_day);
  await startResponse;
  await expect(daysInput).toHaveValue("3");
  await expect(blackoutInput).toHaveAttribute("max", "2");
});


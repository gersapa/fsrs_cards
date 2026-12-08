import { expect, test } from "./fixtures/test";
import type { APIRequestContext } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { endAllSessions } from "./support/sessions";


async function createDeck(
  request: APIRequestContext,
  name: string,
  presetId?: string,
): Promise<string> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: presetId ?? decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function startSession(
  request: APIRequestContext,
  deckId: string,
): Promise<string> {
  const started = await request.post(`/v1/sessions`, {
    data: {
      scope: { deck_ids: [deckId], include_new: true },
      allow_ahead: false,
      start_ahead: false,
      ahead_horizon_days: 1,
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
  return ((await started.json()) as { session: { session_id: string } }).session
    .session_id;
}

async function openCardActionsTab(
  page: import("@playwright/test").Page,
  tab: string,
): Promise<import("@playwright/test").Locator> {
  const review = page.getByTestId("review-panel");
  await review.getByRole("button", { name: "Card actions", exact: true }).click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await actions.getByRole("tab", { name: tab, exact: true }).click();
  return actions;
}

test("Deck Options floats over Review and restarts the repetition on close", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Timer preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const presetId = ((await presetResponse.json()) as { preset_id: string })
    .preset_id;
  const optionsResponse = await request.get(
    `/v1/presets/${presetId}/options`,
  );
  expect(optionsResponse.ok()).toBeTruthy();
  const options = (await optionsResponse.json()) as { version: number };
  const patched = await request.patch(
    `/v1/presets/${presetId}/options`,
    { data: { version: options.version, show_timer: true } },
  );
  expect(patched.ok()).toBeTruthy();

  const deckId = await createDeck(request, `Floating options ${suffix}`, presetId);
  const front = `Floating options card ${suffix}`;
  const note = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back: "Floating answer" },
    },
  });
  expect(note.ok()).toBeTruthy();
  const sessionId = await startSession(request, deckId);

  try {
    await page.goto("/");
    await expect(page.getByTestId("welcome-panel")).toBeVisible();
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review.getByText(front)).toBeVisible();
    await expect(review.getByText(/Time: \d/)).toBeVisible();

    // Start on the answer side so the close has to return to the question.
    await review.getByRole("button", { name: "Show answer" }).click();
    await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();

    const actions = await openCardActionsTab(page, "Deck");
    await actions.getByRole("button", { name: "Options", exact: true }).click();

    const dialog = page.getByRole("dialog", { name: "Deck options window" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("deck-options-panel")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Help for Deck options" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: /Options for Floating options/ }),
    ).toBeVisible();
    // Review stays mounted behind the floating window.
    await expect(review.getByText(front)).toBeVisible();

    const initial = await dialog.boundingBox();
    const resizer = dialog.getByRole("separator", {
      name: "Resize deck options window",
    });
    const resizerBox = await resizer.boundingBox();
    expect(initial).not.toBeNull();
    expect(resizerBox).not.toBeNull();
    await page.mouse.move(resizerBox!.x + 6, resizerBox!.y + 6);
    await page.mouse.down();
    await page.mouse.move(resizerBox!.x + 66, resizerBox!.y + 46);
    await page.mouse.up();
    const resized = await dialog.boundingBox();
    expect(resized!.width).toBeGreaterThan(initial!.width);
    expect(resized!.height).toBeGreaterThan(initial!.height);

    const title = dialog.getByText("Deck options", { exact: true });
    const titleBox = await title.boundingBox();
    expect(titleBox).not.toBeNull();
    await page.mouse.move(titleBox!.x + 10, titleBox!.y + 8);
    await page.mouse.down();
    await page.mouse.move(titleBox!.x - 50, titleBox!.y - 12);
    await page.mouse.up();
    const moved = await dialog.boundingBox();
    expect(moved!.x).not.toBe(resized!.x);
    expect(moved!.y).not.toBe(resized!.y);

    await dialog
      .getByRole("button", { name: "Close deck options window" })
      .click();

    await expect(dialog).toHaveCount(0);
    // Closing Deck options returns to the Card actions Deck tab, on Options.
    const returned = review.getByRole("dialog", { name: "Card actions" });
    await expect(returned).toBeVisible();
    await expect(
      returned.getByRole("tab", { name: "Deck", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      returned.getByRole("button", { name: "Options", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(returned).toHaveCount(0);
    await expect(review.getByText(front)).toBeVisible();
    // Full restart: question side, no selection, clock at zero.
    await expect(
      review.getByRole("button", { name: "Show answer" }),
    ).toBeVisible();
    await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
    await expect(review.getByText(/Time: [0-1]\.\d/)).toBeVisible();

    // Escape closes the same window and restarts again.
    await review.getByRole("button", { name: "Show answer" }).click();
    const reopened = await openCardActionsTab(page, "Deck");
    await reopened.getByRole("button", { name: "Options", exact: true }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // Escape returns to the menu the same way the close button does.
    await expect(returned).toBeVisible();
    await expect(
      returned.getByRole("tab", { name: "Deck", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      returned.getByRole("button", { name: "Options", exact: true }),
    ).toBeFocused();
    await expect(review.getByText(/Time: [0-1]\.\d/)).toBeVisible();
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("an answered multiple-choice card is re-served after the options window closes", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `MC preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const presetId = ((await presetResponse.json()) as { preset_id: string })
    .preset_id;
  const deckName = `Floating MC ${suffix}`;
  const prompt = `Floating MC prompt ${suffix}`;
  const deckId = await createDeck(request, deckName, presetId);
  const note = await request.post(`/v1/notes`, {
    data: {
      note_type: "multiple_choice",
      deck_id: deckId,
      fields: {
        front: prompt,
        choice_1: "Correct choice",
        choice_2: "Wrong choice",
        correct: "a",
      },
    },
  });
  expect(note.ok()).toBeTruthy();
  const sessionId = await startSession(request, deckId);

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review.getByText(prompt)).toBeVisible();

    await review.getByRole("radio", { name: /Correct choice/ }).check();
    await review.getByRole("button", { name: "Show answer" }).click();
    await expect(review.getByText("Correct", { exact: true })).toBeVisible();

    const actions = await openCardActionsTab(page, "Deck");
    await actions.getByRole("button", { name: "Options", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Deck options window" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // The recorded presentation is replaced so the question side is answerable.
    await expect(review.getByText("Correct", { exact: true })).toHaveCount(0);
    await expect(
      review.getByRole("radio", { name: /Correct choice/ }),
    ).not.toBeChecked();
    await expect(
      review.getByRole("button", { name: "Show answer" }),
    ).toBeDisabled();

    await review.getByRole("radio", { name: /Correct choice/ }).check();
    await review.getByRole("button", { name: "Show answer" }).click();
    await expect(review.getByText("Correct", { exact: true })).toBeVisible();
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

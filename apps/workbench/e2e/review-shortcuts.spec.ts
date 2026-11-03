import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

interface DeckRow {
  deck_id: string;
  preset_id: string;
}

async function createDeck(request: APIRequestContext, name: string): Promise<string> {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as DeckRow[];
  const created = await request.post(`${API}/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function createCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
): Promise<{ noteId: string; cardId: string }> {
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back: "Shortcut answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  const note = (await created.json()) as {
    note_id: string;
    cards: Array<{ card_id: string }>;
  };
  return { noteId: note.note_id, cardId: note.cards[0]!.card_id };
}

async function startSession(request: APIRequestContext, deckId: string): Promise<void> {
  const started = await request.post(`${API}/v1/sessions`, {
    data: {
      mode: "normal",
      scope: { deck_ids: [deckId], include_new: true },
      include_new: true,
      allow_ahead: false,
      start_ahead: false,
      ahead_horizon_days: 1,
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
}

async function latestRating(request: APIRequestContext, cardId: string): Promise<number> {
  const response = await request.get(`${API}/v1/cards/${cardId}/history`);
  expect(response.ok()).toBeTruthy();
  const logs = (await response.json()) as Array<{ rating: number }>;
  return logs[logs.length - 1]!.rating;
}

// A failed assertion must not leave an active session behind for the specs
// that share this library.
test.afterEach(async ({ request }) => {
  const response = await request.get(`${API}/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string };
  } | null;
  if (active) {
    await request.post(`${API}/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("rating keys follow the profile settings and Space/Enter rate Good", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Shortcut deck ${stamp}`);
  const first = await createCard(request, deckId, `First shortcut card ${stamp}`);
  await startSession(request, deckId);

  // Seed non-default keys so the panel's asynchronous load is observable.
  const initial = (await (await request.get(`${API}/v1/settings`)).json()) as {
    version: number;
  };
  const seeded = await request.patch(`${API}/v1/settings`, {
    data: {
      version: initial.version,
      rating_keys: { "1": "q", "2": "w", "3": "e", "4": "r" },
    },
  });
  expect(seeded.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings.getByRole("heading", { name: "Review shortcuts" })).toBeVisible();
  const again = settings.getByLabel("Again", { exact: true });
  await expect(again).toHaveValue("q");
  await again.fill("a");
  await settings.getByLabel("Hard", { exact: true }).fill("s");
  await settings.getByLabel("Good", { exact: true }).fill("d");
  await settings.getByLabel("Easy", { exact: true }).fill("f");
  await expect(again).toHaveValue("a");
  await settings.getByRole("button", { name: "Save review shortcuts" }).click();
  await expect(page.getByText("Review shortcut keys saved.")).toBeVisible();
  const saved = (await (await request.get(`${API}/v1/settings`)).json()) as {
    rating_keys: Record<string, string>;
  };
  expect(saved.rating_keys).toEqual({ "1": "a", "2": "s", "3": "d", "4": "f" });

  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(`First shortcut card ${stamp}`)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Hard/ })).toHaveAttribute(
    "title",
    "Hard (s)",
  );
  await page.keyboard.press("s");
  await expect(review.getByText(`First shortcut card ${stamp}`)).toHaveCount(0);
  expect(await latestRating(request, first.cardId)).toBe(2);

  // Space submits Good on the answer side.
  const second = await createCard(request, deckId, `Space shortcut card ${stamp}`);
  await startSession(request, deckId);
  await page.reload();
  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await expect(review.getByText(`Space shortcut card ${stamp}`)).toBeVisible();
  // Focusing an activity button would make Space activate it instead of rating.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await expect(review.getByText("Shortcut answer")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(review.getByText(`Space shortcut card ${stamp}`)).toHaveCount(0);
  expect(await latestRating(request, second.cardId)).toBe(3);

  // Enter submits Good as well.
  const third = await createCard(request, deckId, `Enter shortcut card ${stamp}`);
  await startSession(request, deckId);
  await page.reload();
  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await expect(review.getByText(`Enter shortcut card ${stamp}`)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await page.keyboard.press("Enter");
  await expect(review.getByText(`Enter shortcut card ${stamp}`)).toHaveCount(0);
  expect(await latestRating(request, third.cardId)).toBe(3);
});

import { expect } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

export interface SessionRow {
  session_id: string;
  status: string;
}

export async function listSessions(
  request: APIRequestContext,
): Promise<SessionRow[]> {
  const response = await request.get(`${API}/v1/sessions?limit=200`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as SessionRow[];
}

export async function endAllSessions(
  request: APIRequestContext,
): Promise<void> {
  for (const session of await listSessions(request)) {
    if (session.status === "active" || session.status === "paused") {
      await request.post(`${API}/v1/sessions/${session.session_id}/end`, {
        data: { reason: "manual" },
      });
    }
  }
}

export async function listRecycleBin(
  request: APIRequestContext,
): Promise<SessionRow[]> {
  const response = await request.get(
    `${API}/v1/sessions?limit=200&deleted=true`,
  );
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as SessionRow[];
}

export async function purgeAllDeletedSessions(
  request: APIRequestContext,
): Promise<void> {
  for (const session of await listRecycleBin(request)) {
    await request.delete(`${API}/v1/sessions/${session.session_id}/purge`);
  }
}

export async function deleteSession(
  request: APIRequestContext,
  sessionId: string,
): Promise<void> {
  const response = await request.delete(`${API}/v1/sessions/${sessionId}`);
  expect(response.status()).toBe(204);
}

export async function restoreSession(
  request: APIRequestContext,
  sessionId: string,
): Promise<void> {
  const response = await request.post(
    `${API}/v1/sessions/${sessionId}/restore`,
  );
  expect(response.status()).toBe(204);
}

export async function purgeSession(
  request: APIRequestContext,
  sessionId: string,
): Promise<void> {
  const response = await request.delete(
    `${API}/v1/sessions/${sessionId}/purge`,
  );
  expect(response.status()).toBe(204);
}

export async function getActiveSession(
  request: APIRequestContext,
): Promise<{ session: { session_id: string; status: string } } | null> {
  const response = await request.get(`${API}/v1/sessions/active`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
}

export async function cardHistory(
  request: APIRequestContext,
  cardId: string,
): Promise<Array<{ rating: number }>> {
  const response = await request.get(`${API}/v1/cards/${cardId}/history`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Array<{ rating: number }>;
}

export async function reviewCard(
  request: APIRequestContext,
  sessionId: string,
  cardId: string,
  rating = 3,
): Promise<void> {
  const response = await request.post(`${API}/v1/reviews`, {
    data: { session_id: sessionId, card_id: cardId, rating },
  });
  expect(response.ok()).toBeTruthy();
}

export async function createDeck(
  request: APIRequestContext,
  name: string,
  parentId?: string,
): Promise<string> {
  const decks = (await (
    await request.get(`${API}/v1/decks`)
  ).json()) as Array<{ preset_id: string }>;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id, parent_id: parentId ?? null },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

export async function createCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
): Promise<string> {
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back: "History answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { cards: Array<{ card_id: string }> })
    .cards[0]!.card_id;
}

export async function startSession(
  request: APIRequestContext,
  deckId: string,
): Promise<string> {
  const started = await request.post(`${API}/v1/sessions`, {
    data: {
      scope: { deck_ids: [deckId], include_new: true },
      settings: { randomization_mode: "off" },
      seed: 17,
    },
  });
  expect(started.ok()).toBeTruthy();
  return ((await started.json()) as { session: { session_id: string } }).session
    .session_id;
}

export async function pauseSession(
  request: APIRequestContext,
  sessionId: string,
): Promise<void> {
  const response = await request.post(
    `${API}/v1/sessions/${sessionId}/pause`,
  );
  expect(response.ok()).toBeTruthy();
}

export async function endSession(
  request: APIRequestContext,
  sessionId: string,
): Promise<void> {
  const response = await request.post(`${API}/v1/sessions/${sessionId}/end`, {
    data: { reason: "manual" },
  });
  expect(response.ok()).toBeTruthy();
}

export async function raiseDailyLimits(
  request: APIRequestContext,
): Promise<() => Promise<void>> {
  const presets = (await (
    await request.get(`${API}/v1/presets`)
  ).json()) as Array<{
    preset_id: string;
    version: number;
    new_per_day: number;
    reviews_per_day: number;
  }>;
  const preset = presets[0]!;
  const updated = await request.patch(`${API}/v1/presets/${preset.preset_id}`, {
    data: { version: preset.version, new_per_day: 1000, reviews_per_day: 1000 },
  });
  expect(updated.ok()).toBeTruthy();
  const version = ((await updated.json()) as { version: number }).version;
  return async () => {
    await request.patch(`${API}/v1/presets/${preset.preset_id}`, {
      data: {
        version,
        new_per_day: preset.new_per_day,
        reviews_per_day: preset.reviews_per_day,
      },
    });
  };
}

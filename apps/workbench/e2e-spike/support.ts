import type { APIRequestContext } from "@playwright/test";

/** Seed a root deck in the calling worker's library. */
export async function seedDeck(
  api: APIRequestContext,
  name: string,
): Promise<string> {
  const response = await api.get("/v1/decks");
  if (!response.ok()) {
    throw new Error(`GET /v1/decks failed: ${response.status()}`);
  }
  const decks = (await response.json()) as Array<{ preset_id: string }>;
  if (!decks[0]) {
    throw new Error("the worker library has no deck to borrow a preset from");
  }
  const created = await api.post("/v1/decks", {
    data: { name, parent_id: null, preset_id: decks[0].preset_id },
  });
  if (!created.ok()) {
    throw new Error(
      `POST /v1/decks failed: ${created.status()} ${await created.text()}`,
    );
  }
  return ((await created.json()) as { deck_id: string }).deck_id;
}

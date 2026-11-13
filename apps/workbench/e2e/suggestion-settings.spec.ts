import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { imagePayload, pngWithMarker } from "./support/media";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

async function openSettings(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
}

async function resetSuggestionSettings(request: APIRequestContext) {
  const settings = (await (await request.get(`${API}/v1/settings`)).json()) as {
    version: number;
  };
  const response = await request.patch(`${API}/v1/settings`, {
    data: {
      version: settings.version,
      suggestions: {
        max_tags: 7,
        tag_min_similarity: 0.30,
        max_decks: 4,
        deck_min_similarity: 0.30,
      },
    },
  });
  expect(response.ok()).toBeTruthy();
}

test("the settings panel configures Fast Add suggestion caps", async ({
  page,
  request,
}) => {
  await resetSuggestionSettings(request);
  await openSettings(page);

  const section = page.getByTestId("suggestion-settings");
  await expect(section).toBeVisible();
  await expect(section.getByTestId("suggestion-max-tags")).toHaveValue("7");
  await expect(section.getByTestId("suggestion-tag-min")).toHaveValue("30");
  await expect(section.getByTestId("suggestion-max-decks")).toHaveValue("4");
  await expect(section.getByTestId("suggestion-deck-min")).toHaveValue("30");

  await section.getByTestId("suggestion-max-tags").fill("9");
  await section.getByTestId("suggestion-tag-min").fill("40");
  await section.getByTestId("suggestion-max-decks").fill("6");
  await section.getByTestId("suggestion-deck-min").fill("55");
  await section.getByTestId("suggestion-save").click();
  await expect(page.getByText("Saved Fast Add suggestions.")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const reloaded = page.getByTestId("suggestion-settings");
  await expect(reloaded.getByTestId("suggestion-max-tags")).toHaveValue("9");
  await expect(reloaded.getByTestId("suggestion-tag-min")).toHaveValue("40");
  await expect(reloaded.getByTestId("suggestion-max-decks")).toHaveValue("6");
  await expect(reloaded.getByTestId("suggestion-deck-min")).toHaveValue("55");

  const settings = (await (await request.get(`${API}/v1/settings`)).json()) as {
    suggestions: Record<string, number>;
  };
  expect(settings.suggestions).toEqual({
    max_tags: 9,
    tag_min_similarity: 0.4,
    max_decks: 6,
    deck_min_similarity: 0.55,
  });

  await resetSuggestionSettings(request);
});

test("Fast Add shows the returned deck hints without applying one", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
  }>;
  const presetId = decks[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const created: Array<{ deck_id: string; name: string }> = [];
  for (const name of [`Hint A ${suffix}`, `Hint B ${suffix}`]) {
    const response = await request.post(`${API}/v1/decks`, {
      data: { name, preset_id: presetId },
    });
    expect(response.ok()).toBeTruthy();
    created.push((await response.json()) as { deck_id: string; name: string });
  }

  await page.route("**/api/v1/retrieval/suggest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        tags: [],
        decks: created.map((deck, index) => ({
          deck_id: deck.deck_id,
          score: 0.5 - index * 0.1,
          support: 3,
        })),
        indexed: 20,
        total: 20,
        coverage: 1,
      }),
    });
  });

  await page.goto("/");
  await page.getByTestId("add-note-shortcut").click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await dialog
    .getByRole("textbox", { name: "Front" })
    .fill("A question that asks for deck hints");
  await expect(
    dialog.locator("strong", { hasText: created[0]!.name }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    dialog.locator("strong", { hasText: created[1]!.name }),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Use" })).toHaveCount(2);
  await expect(dialog.getByLabel("Deck")).not.toHaveValue(created[0]!.deck_id);
  await expect(dialog.getByLabel("Deck")).not.toHaveValue(created[1]!.deck_id);
});


test("Media Library tag suggestion settings persist and reset", async ({
  page,
}) => {
  await openSettings(page);
  const section = page.getByTestId("media-tag-suggestion-settings");
  await expect(section).toBeVisible();

  const toggle = section.getByTestId("media-tag-suggestion-toggle");
  const semantic = section.getByTestId("media-tag-suggestion-semantic");
  const maximum = section.getByTestId("media-tag-suggestion-max");
  const threshold = section.getByTestId("media-tag-suggestion-threshold");
  const semanticLimit = section.getByTestId(
    "media-tag-suggestion-semantic-limit",
  );
  const noteLimit = section.getByTestId("media-tag-suggestion-note-limit");

  await expect(toggle).toBeChecked();
  await expect(semantic).toBeChecked();
  await expect(maximum).toHaveValue("8");
  await expect(threshold).toHaveValue("30");
  await expect(semanticLimit).toHaveValue("2");
  await expect(noteLimit).toHaveValue("5");

  await maximum.selectOption("4");
  await semantic.uncheck();
  await expect(threshold).toBeDisabled();
  await expect(semanticLimit).toBeDisabled();
  await toggle.uncheck();
  await expect(maximum).toBeDisabled();
  await expect(noteLimit).toBeDisabled();

  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const reloaded = page.getByTestId("media-tag-suggestion-settings");
  await expect(
    reloaded.getByTestId("media-tag-suggestion-toggle"),
  ).not.toBeChecked();
  await expect(
    reloaded.getByTestId("media-tag-suggestion-max"),
  ).toHaveValue("4");

  await reloaded.getByRole("button", { name: "Reset media suggestions" }).click();
  await expect(
    reloaded.getByTestId("media-tag-suggestion-toggle"),
  ).toBeChecked();
  await expect(
    reloaded.getByTestId("media-tag-suggestion-semantic"),
  ).toBeChecked();
  await expect(
    reloaded.getByTestId("media-tag-suggestion-max"),
  ).toHaveValue("8");
  await expect(
    reloaded.getByTestId("media-tag-suggestion-semantic-limit"),
  ).toHaveValue("2");
  await expect(
    reloaded.getByTestId("media-tag-suggestion-note-limit"),
  ).toHaveValue("5");
});


test("disabling media suggestions prevents the dialog request", async ({
  page,
  request,
}) => {
  const token = `suggest-off-${Date.now()}`;
  const uploaded = await request.post("/api/v1/media", {
    multipart: {
      file: imagePayload(
        `${token}.png`,
        "image/png",
        pngWithMarker(token),
      ),
    },
  });
  expect(uploaded.status()).toBe(201);
  const mediaId = (await uploaded.json()).media_id as string;
  let requests = 0;
  await page.route("**/api/v1/media/*/tag-suggestions*", async (route) => {
    requests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [],
        mode: "lexical",
        indexed: 0,
        total: 0,
        coverage: 0,
      }),
    });
  });

  await openSettings(page);
  const section = page.getByTestId("media-tag-suggestion-settings");
  await section.getByTestId("media-tag-suggestion-toggle").uncheck();

  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette
    .getByPlaceholder("Type a command…")
    .fill("Open Media Library panel");
  await palette.getByPlaceholder("Type a command…").press("Enter");
  const panel = page.getByTestId("media-panel");
  await expect(panel).toBeVisible();
  const search = panel.getByLabel("Search media names and tags");
  await search.fill(token);
  await search.press("Enter");
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();
  await row.click();
  await row.click({ button: "right" });
  await page.getByTestId("media-row-menu").getByText("Edit tags…").click();
  await expect(
    page.getByRole("dialog", { name: "Edit media tags" }),
  ).toBeVisible();
  await page.waitForTimeout(600);

  expect(requests).toBe(0);
  await expect(page.getByTestId("media-tag-suggestions")).toHaveCount(0);
});

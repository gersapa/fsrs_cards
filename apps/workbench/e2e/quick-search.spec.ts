import { expect, test } from "./fixtures/test";


async function createQuickNotes(
  request: import("@playwright/test").APIRequestContext,
  count: number,
  token: string,
) {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deck = decks[0]!;
  const notes: Array<{
    front: string;
    back: string;
    note_id: string;
    card_id: string;
    deck_id: string;
  }> = [];
  for (let index = 0; index < count; index += 1) {
    const front = `${token} ${String.fromCharCode(65 + index)}`;
    const back = `Back ${token} ${index}`;
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front, back },
      },
    });
    expect(created.ok()).toBeTruthy();
    const note = (await created.json()) as {
      note_id: string;
      cards: Array<{ card_id: string }>;
    };
    notes.push({
      front,
      back,
      note_id: note.note_id,
      card_id: note.cards[0]!.card_id,
      deck_id: deck.deck_id,
    });
  }
  return notes;
}

async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const active = await request.get(`/v1/sessions/active`);
  if (!active.ok()) {
    return;
  }
  const state = (await active.json()) as {
    session?: { session_id: string; status: string };
  } | null;
  if (state?.session?.status === "active") {
    await request.post(`/v1/sessions/${state.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

async function openQuickSearch(page: import("@playwright/test").Page) {  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByTestId("decks-action-search").click();
  const quick = page.getByTestId("quick-search-panel");
  await expect(quick).toBeVisible();
  return { quick, sidebar };
}

test.afterEach(async ({ request }) => {
  await endActiveSession(request);
});

test("Quick Search surfaces help", async ({ page }) => {
  const { quick } = await openQuickSearch(page);
  await expect(
    quick.getByRole("button", { name: "Help for Quick Search" }),
  ).toBeVisible();
});

test("Quick Search opens from the sidebar and searches as you type", async ({
  page,
  request,
}) => {
  const token = `qs-open-${Date.now()}`;
  await createQuickNotes(request, 3, token);

  const { quick, sidebar } = await openQuickSearch(page);
  await expect(quick.getByRole("searchbox", { name: "Quick search", exact: true })).toBeFocused();
  await expect(quick.locator("aside")).toHaveCount(0);

  await quick.getByRole("searchbox", { name: "Quick search", exact: true }).fill(token);
  const results = quick.getByTestId("quick-search-result");
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText(`${token} A`);
  await expect(results.first()).toContainText(`Back ${token} 0`);

  // The Search action focuses the same panel instead of duplicating it.
  await sidebar.getByTestId("decks-action-search").click();
  await expect(page.getByTestId("quick-search-panel")).toHaveCount(1);
  await expect(quick.getByRole("searchbox", { name: "Quick search", exact: true })).toBeFocused();

  await quick.getByRole("searchbox", { name: "Quick search", exact: true }).fill("");
  await expect(quick.getByTestId("quick-search-result")).toHaveCount(0);
  await expect(quick).toContainText("Type a Browser search");
});

test("Quick Search settings drive rows and the hover preview", async ({
  page,
  request,
}) => {
  const token = `qs-settings-${Date.now()}`;
  await createQuickNotes(request, 5, token);

  await page.goto("/");
  await expect(page.getByTestId("activity-bar")).toBeVisible();
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByRole("textbox").fill("Open Settings panel");
  await page.keyboard.press("Enter");

  const settings = page.getByTestId("settings-panel");
  const section = settings.getByTestId("quick-search-settings");
  await expect(section).toBeVisible();
  await section.getByLabel("Rows shown").fill("4");
  await section.getByLabel("Hover preview delay (ms)").fill("300");
  await section.getByLabel("Thumbnail width (px)").fill("320");

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByTestId("decks-action-search").click();
  const quick = page.getByTestId("quick-search-panel");
  await quick.getByRole("searchbox", { name: "Quick search", exact: true }).fill(token);
  await expect(quick.getByTestId("quick-search-result")).toHaveCount(4);

  const preview = page.getByTestId("quick-search-preview");
  const first = quick.getByTestId("quick-search-result").first();
  await first.hover();
  await page.waitForTimeout(120);
  await expect(preview).toHaveCount(0);
  await expect(preview).toBeVisible({ timeout: 1500 });
  await expect(preview).toHaveCSS("width", "320px");
  await expect(preview).toContainText(`${token} A`);

  // The thumbnail overlays the rows and its right edge matches the search box.
  const previewBox = await preview.boundingBox();
  const barBox = await quick.getByTestId("quick-search-bar").boundingBox();
  expect(previewBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect(
    Math.abs(
      previewBox!.x + previewBox!.width - (barBox!.x + barBox!.width),
    ),
  ).toBeLessThanOrEqual(1);

  // Escape dismisses the hover preview, whether or not the search box has focus.
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
});

test("Quick Search selects a block and reviews without a session", async ({
  page,
  request,
}) => {
  const token = `qs-review-${Date.now()}`;
  const notes = await createQuickNotes(request, 3, token);
  await endActiveSession(request);

  const { quick, sidebar } = await openQuickSearch(page);
  await quick.getByRole("searchbox", { name: "Quick search", exact: true }).fill(token);
  const results = quick.getByTestId("quick-search-result");
  await expect(results).toHaveCount(3);
  await results.nth(0).click();
  await results.nth(1).click({ modifiers: ["Shift"] });
  await expect(results.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(results.nth(1)).toHaveAttribute("aria-selected", "true");

  await quick.getByRole("searchbox", { name: "Quick search", exact: true }).focus();
  await page.keyboard.press("Enter");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(
    "Ad-hoc review",
  );
  await expect
    .poll(async () => {
      const active = await request.get(`/v1/sessions/active`);
      if (!active.ok()) {
        return null;
      }
      const state = (await active.json()) as {
        session?: { session_id: string };
      } | null;
      return state?.session?.session_id ?? null;
    })
    .toBeNull();
  await endActiveSession(request);

  // The right-click menu reviews the selected card too.
  await sidebar.getByTestId("decks-action-search").click();
  const second = page.getByTestId("quick-search-panel");
  await second.getByRole("searchbox", { name: "Quick search", exact: true }).fill(token);
  await expect(second.getByTestId("quick-search-result")).toHaveCount(3);
  await second
    .getByTestId("quick-search-result")
    .first()
    .click({ button: "right" });
  const menu = page.getByTestId("quick-search-menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Review" }).click();
  await page
    .getByRole("menu", { name: "Review" })
    .getByRole("menuitem", { name: "Standard" })
    .click();
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await expect(
    page.getByTestId("review-panel").getByTestId("review-adhoc-mode"),
  ).toContainText("Ad-hoc review");
  await expect
    .poll(async () => {
      const active = await request.get(`/v1/sessions/active`);
      if (!active.ok()) {
        return null;
      }
      const state = (await active.json()) as {
        session?: { session_id: string };
      } | null;
      return state?.session?.session_id ?? null;
    })
    .toBeNull();
  await endActiveSession(request);
});

test("clicking or reviewing a result dismisses the hover preview", async ({
  page,
  request,
}) => {
  const token = `qs-preview-${Date.now()}`;
  await createQuickNotes(request, 3, token);
  await endActiveSession(request);

  const { quick } = await openQuickSearch(page);
  const search = quick.getByRole("searchbox", {
    name: "Quick search",
    exact: true,
  });
  await search.fill(token);
  const results = quick.getByTestId("quick-search-result");
  await expect(results).toHaveCount(3);
  const preview = page.getByTestId("quick-search-preview");

  await results.first().hover();
  await expect(preview).toBeVisible({ timeout: 1500 });
  await results.first().click();
  await expect(preview).toHaveCount(0);

  await results.nth(1).hover();
  await expect(preview).toBeVisible({ timeout: 1500 });
  await search.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await expect(preview).toHaveCount(0);
  await endActiveSession(request);
});

test("the meaning field is disabled when retrieval is unavailable", async ({
  page,
}) => {
  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: false,
        model_id: null,
        dimension: 0,
        indexed: 0,
        total: 0,
        stale: false,
        coverage: 0,
      },
    }),
  );
  const { quick } = await openQuickSearch(page);
  await expect(quick.getByLabel("Quick search by meaning")).toBeDisabled();
});

test("the meaning field finds notes and reviews their cards", async ({
  page,
  request,
}) => {
  const token = `qs-semantic-${Date.now()}`;
  const [note] = await createQuickNotes(request, 1, token);
  expect(note).toBeTruthy();

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 0,
        total: 1,
        stale: 1,
        coverage: 0,
      },
    }),
  );
  await page.route("**/v1/retrieval/search", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            note_id: note!.note_id,
            deck_id: note!.deck_id,
            note_type: "basic",
            fields: { front: note!.front, back: note!.back },
            tags: [],
            score: 0.9,
          },
        ],
        matched: 1,
        indexed: 1,
        total: 1,
        coverage: 1,
      },
    }),
  );
  const { quick } = await openQuickSearch(page);
  const meaning = quick.getByLabel("Quick search by meaning");
  await expect(meaning).toBeEnabled();
  await meaning.fill("semantic question");
  await expect(quick).toContainText("Semantic index: 0/1");
  await expect(quick).toContainText("updates in the background");

  const results = quick.getByTestId("quick-search-result");
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText("#1 · 90%");
  await expect(results.first()).toContainText(note!.front);
  await expect(results.first()).toContainText(note!.back);

  // Open in Browser is available even when every result already fits.
  const more = quick.getByTestId("quick-search-more");
  await expect(more.getByRole("button", { name: "Open in Browser" })).toBeVisible();
  await expect(more.getByRole("button", { name: "Show more" })).toHaveCount(0);

  await results.first().click();
  await quick.getByRole("searchbox", { name: "Quick search", exact: true }).focus();
  await page.keyboard.press("Enter");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(
    "Ad-hoc review",
  );
  await expect
    .poll(async () => {
      const active = await request.get(`/v1/sessions/active`);
      if (!active.ok()) {
        return null;
      }
      const state = (await active.json()) as {
        session?: { session_id: string };
      } | null;
      return state?.session?.session_id ?? null;
    })
    .toBeNull();
  await endActiveSession(request);
});

test("Quick Search shows ten rows, expands, and hands off to the Browser", async ({
  page,
  request,
}) => {
  const token = `qs-full-${Date.now()}`;
  await createQuickNotes(request, 25, token);

  await page.goto("/");
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("textbox").fill("Open Settings panel");
  await page.keyboard.press("Enter");

  const settings = page.getByTestId("settings-panel");
  const browserSection = settings.getByTestId("browser-search-settings");
  await expect(browserSection).toBeVisible();
  await expect(
    browserSection.getByLabel("Semantic results (notes)"),
  ).toHaveValue("40");
  await expect(browserSection.getByLabel("Minimum similarity (%)")).toHaveValue(
    "0",
  );
  await expect(browserSection.getByLabel("Cards per page")).toHaveValue("400");
  await expect(
    browserSection.getByTestId("browse-hover-preview-delay"),
  ).toHaveValue("800");
  await expect(
    browserSection.getByLabel(
      "Keep the semantic index updated automatically",
    ),
  ).toBeChecked();
  await browserSection.getByLabel("Semantic results (notes)").fill("50");
  await expect(
    browserSection.getByLabel("Semantic results (notes)"),
  ).toHaveValue("50");

  const quickSettings = settings.getByTestId("quick-search-settings");
  await expect(quickSettings.getByLabel("Rows shown")).toHaveValue("10");
  await quickSettings.getByLabel("Rows shown").fill("10");
  await expect(quickSettings.getByLabel("Rows shown")).toHaveValue("10");

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  await page.getByTestId("contextual-sidebar").getByTestId("decks-action-search").click();
  const quick = page.getByTestId("quick-search-panel");
  await quick
    .getByRole("searchbox", { name: "Quick search", exact: true })
    .fill(token);
  await expect(quick.getByTestId("quick-search-result")).toHaveCount(10);
  const more = quick.getByTestId("quick-search-more");
  await expect(more).toContainText("Showing 10 of 25 matches.");
  await more.getByRole("button", { name: "Show more" }).click();
  await expect(quick.getByTestId("quick-search-result")).toHaveCount(20);
  await expect(more).toContainText("Showing 20 of 25 matches.");
  await expect(more.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await more.getByRole("button", { name: "Open in Browser" }).click();

  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  await expect(browse.getByLabel("Search cards")).toHaveValue(token);
  // The grid counts every match but only mounts the visible window.
  await expect(browse.locator("table")).toHaveAttribute("aria-rowcount", "26");
  const rendered = browse.locator("tbody tr[data-card-id]");
  await expect.poll(() => rendered.count()).toBeGreaterThan(0);
  expect(await rendered.count()).toBeLessThan(26);
});

test("numeric settings can be cleared and restore their default", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("textbox").fill("Open Settings panel");
  await page.keyboard.press("Enter");

  const settings = page.getByTestId("settings-panel");
  const browserSection = settings.getByTestId("browser-search-settings");
  const semantic = browserSection.getByLabel("Semantic results (notes)");
  await expect(semantic).toHaveValue("40");
  await semantic.fill("");
  await expect(semantic).toHaveValue("");
  await semantic.blur();
  await expect(semantic).toHaveValue("40");
});

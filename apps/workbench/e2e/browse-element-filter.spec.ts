import { expect, test, type Locator, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { reviewCard } from "./support/sessions";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 200 }),
    );
  });
});

async function openBrowse(page: Page): Promise<Locator> {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  return browse;
}

async function openStrip(browse: Locator): Promise<Locator> {
  const strip = browse.locator("#browse-filter-strip");
  if (!(await strip.isVisible())) {
    await browse.getByTestId("browse-filter-toggle").click();
  }
  await expect(strip).toBeVisible();
  return strip;
}

test("row builder applies ranges, chips, and composes with the search", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const tag = `ef-${stamp}`;
  const frontA = `Element alpha ${stamp}`;
  const frontB = `Element beta ${stamp}`;
  const deck = ((await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>)[0]!;

  for (const [front, back] of [
    [frontA, "A"],
    [frontB, "B"],
  ] as const) {
    const response = await request.post("/v1/notes", {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front, back },
        tags: [tag],
      },
    });
    expect(response.ok()).toBeTruthy();
  }

  const scoped = (await (
    await request.get("/v1/browser/cards", {
      params: { query: `tag:${tag}`, limit: 10 },
    })
  ).json()) as { items: Array<{ card_id: string; fields: { front: string } }> };
  const cardA = scoped.items.find((row) => row.fields.front === frontA)!.card_id;
  const cardB = scoped.items.find((row) => row.fields.front === frontB)!.card_id;
  for (const [cardId, tier] of [
    [cardA, "a"],
    [cardB, "c"],
  ] as const) {
    const response = await request.patch(`/v1/cards/${cardId}/importance`, {
      data: { tier },
    });
    expect(response.ok()).toBeTruthy();
  }

  const browse = await openBrowse(page);
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.getByText(frontA)).toBeVisible();
  await expect(browse.getByText(frontB)).toBeVisible();

  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");
  await expect(rows).toHaveCount(3);

  const importanceRow = rows.nth(2);
  await importanceRow.getByLabel("Importance tier").selectOption("a");
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/prop:importance=a/);
  await expect(search).toHaveValue(new RegExp(`tag:${tag}`));
  await expect(browse.getByText(frontA)).toBeVisible();
  await expect(browse.getByText(frontB)).toHaveCount(0);

  // One mode toggle flips the whole row.
  const mode = importanceRow.getByTestId("browse-filter-mode");
  await expect(mode).toHaveText("Include");
  await mode.click();
  await expect(mode).toHaveText("Exclude");
  await expect(strip.getByTestId("browse-filter-query")).toContainText(
    "-(prop:importance=a)",
  );
  await mode.click();
  await expect(mode).toHaveText("Include");

  // Numeric values stay available and validate their range.
  await importanceRow.getByLabel("Importance comparison").selectOption("value");
  await importanceRow.getByLabel("Minimum importance").fill("5");
  await importanceRow.getByLabel("Maximum importance").fill("1");
  await expect(strip.getByTestId("browse-filter-apply")).toBeDisabled();
  await expect(
    importanceRow.getByText("Minimum must be at most the maximum."),
  ).toBeVisible();
  await importanceRow.getByLabel("Maximum importance").fill("5");

  // Deck chips stay visible and compose with the range row.
  const deckRow = rows.nth(0);
  await deckRow.getByTestId("browse-filter-edit-values").click();
  const deckPicker = strip.getByRole("group", { name: "Choose decks" });
  await deckPicker.getByRole("checkbox", { name: /Default/ }).check();
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/deck:Default/);
  await expect(search).toHaveValue(/prop:importance=5/);

  // State chips use the same visible model.
  const stateRow = rows.nth(1);
  await stateRow.getByTestId("browse-filter-edit-values").click();
  const statePicker = strip.getByRole("group", { name: "Choose states" });
  await statePicker.getByRole("checkbox", { name: "New" }).check();
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/is:new/);

  // The chevron collapses only the body; the top button hides the whole bar.
  await strip.getByTestId("browse-filter-collapse").click();
  await expect(strip.getByTestId("browse-filter-row")).toHaveCount(0);
  await expect(strip).toBeVisible();
  await browse.getByTestId("browse-filter-toggle").click();
  await expect(strip).not.toBeVisible();
  await browse.getByTestId("browse-filter-toggle").click();
  await expect(strip).toBeVisible();
  await expect(strip.getByTestId("browse-filter-row")).toHaveCount(3);

  // The applied draft survives a reload.
  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded).toBeVisible();
  const reloadedStrip = await openStrip(reloaded);
  await expect(
    reloadedStrip
      .getByTestId("browse-filter-row")
      .nth(2)
      .getByLabel("Minimum importance"),
  ).toHaveValue("5");
});

test("Added row writes date and last-N-days terms", async ({ page }) => {
  const browse = await openBrowse(page);
  const search = browse.getByLabel("Search cards");
  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");

  await strip.getByTestId("browse-filter-add-row").click();
  const row = rows.last();
  await row.getByTestId("browse-filter-term").selectOption("added");
  await expect(row.getByLabel("Added input mode")).toHaveValue("absolute");

  await row.getByLabel("Added start date").fill("2000-01-01");
  await row.getByLabel("Added end date").fill("2099-12-31");
  await expect(strip.getByTestId("browse-filter-query")).toContainText(
    "prop:added_day>=2000-01-01",
  );
  await expect(strip.getByTestId("browse-filter-query")).toContainText(
    "prop:added_day<=2099-12-31",
  );
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/prop:added_day>=2000-01-01/);
  await expect(search).toHaveValue(/prop:added_day<=2099-12-31/);

  await row.getByLabel("Added input mode").selectOption("relative");
  await expect(row.getByLabel("Added start date")).toHaveCount(0);
  await row.getByLabel("Added days").fill("7");
  await expect(strip.getByTestId("browse-filter-query")).toContainText(
    "(added:7)",
  );
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/added:7/);

  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded).toBeVisible();
  const reloadedStrip = await openStrip(reloaded);
  await expect(reloadedStrip.getByLabel("Added days").last()).toHaveValue("7");
});

test("boolean rows and the saved-filter manager round-trip", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const tag = `ef-status-${stamp}`;
  const frontA = `Element status alpha ${stamp}`;
  const frontB = `Element status beta ${stamp}`;
  const deck = ((await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>)[0]!;

  for (const [front, back] of [
    [frontA, "A"],
    [frontB, "B"],
  ] as const) {
    const response = await request.post("/v1/notes", {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front, back },
        tags: [tag],
      },
    });
    expect(response.ok()).toBeTruthy();
  }
  const scoped = (await (
    await request.get("/v1/browser/cards", {
      params: { query: `tag:${tag}`, limit: 10 },
    })
  ).json()) as { items: Array<{ card_id: string; fields: { front: string } }> };
  const cardB = scoped.items.find((row) => row.fields.front === frontB)!.card_id;
  expect((await request.post(`/v1/cards/${cardB}/suspend`)).ok()).toBeTruthy();

  const browse = await openBrowse(page);
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.getByText(frontA)).toBeVisible();
  await expect(browse.getByText(frontB)).toBeVisible();

  const strip = await openStrip(browse);
  await strip.getByTestId("browse-filter-add-row").click();
  const rows = strip.getByTestId("browse-filter-row");
  await expect(rows).toHaveCount(4);
  const booleanRow = rows.nth(3);
  await booleanRow.getByTestId("browse-filter-term").selectOption("suspended");
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/is:suspended/);
  await expect(browse.getByText(frontB)).toBeVisible();
  await expect(browse.getByText(frontA)).toHaveCount(0);

  // Save the filter, rename it, load it, and delete it from one manager.
  const name = `Suspended ${stamp}`;
  const renamed = `Suspended renamed ${stamp}`;
  await strip.getByTestId("browse-filter-saved").click();
  const manager = page.getByRole("dialog", { name: "Saved filters" });
  await expect(manager).toBeVisible();
  await manager.getByTestId("browse-filter-save-name").fill(name);
  await manager.getByTestId("browse-filter-save").click();
  const savedRow = manager
    .getByTestId("browse-filter-saved-row")
    .filter({ hasText: name });
  await expect(savedRow).toBeVisible();
  await expect(savedRow).toContainText("Filter");

  await savedRow.getByRole("button", { name: "Rename" }).click();
  const renameInput = manager.getByTestId("browse-filter-rename-input");
  await expect(renameInput).toBeVisible();
  await renameInput.fill(renamed);
  await manager
    .getByRole("button", { name: "Save", exact: true })
    .click();
  const renamedRow = manager
    .getByTestId("browse-filter-saved-row")
    .filter({ hasText: renamed });
  await expect(renamedRow).toBeVisible();

  await renamedRow.getByRole("button", { name: "Load" }).click();
  await expect(manager).not.toBeVisible();
  await expect(search).toHaveValue(/is:suspended/);

  await strip.getByTestId("browse-filter-saved").click();
  const reloadedManager = page.getByRole("dialog", { name: "Saved filters" });
  const reloadedRow = reloadedManager
    .getByTestId("browse-filter-saved-row")
    .filter({ hasText: renamed });
  await expect(reloadedRow).toBeVisible();
  await reloadedRow.getByRole("button", { name: "Delete" }).click();
  await expect(reloadedRow).toHaveCount(0);
});

test("tag rows switch between child tags and exact tags", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const parentTag = `zzparent${stamp}`;
  const parentFront = `Tag parent ${stamp}`;
  const childFront = `Tag child ${stamp}`;
  const deck = ((await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>)[0]!;
  for (const [front, tags] of [
    [parentFront, [parentTag]],
    [childFront, [`${parentTag}::child`]],
  ] as const) {
    const response = await request.post("/v1/notes", {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front, back: "Answer" },
        tags,
      },
    });
    expect(response.ok()).toBeTruthy();
  }

  const browse = await openBrowse(page);
  const strip = await openStrip(browse);
  await strip.getByTestId("browse-filter-add-row").click();
  const row = strip.getByTestId("browse-filter-row").last();
  await row.getByTestId("browse-filter-term").selectOption("tag");
  const picker = strip.getByRole("group", { name: "Choose tags" });
  await picker.getByTestId("browse-filter-tag-search").fill(parentTag);
  await picker
    .getByRole("checkbox", { name: parentTag, exact: true })
    .check();
  // Non-focusable space inside the row keeps the picker open.
  await row.locator("b").first().click();
  await expect(picker).toBeVisible();
  await strip.getByTestId("browse-filter-apply").click();
  await expect(browse.getByText(parentFront)).toBeVisible();
  await expect(browse.getByText(childFront)).toBeVisible();

  await row.getByTestId("browse-filter-edit-values").click();
  const exactPicker = strip.getByRole("group", { name: "Choose tags" });
  await exactPicker
    .getByRole("checkbox", { name: "Include child tags" })
    .uncheck();
  await strip.getByTestId("browse-filter-apply").click();
  await expect(browse.getByText(parentFront)).toBeVisible();
  await expect(browse.getByText(childFront)).toHaveCount(0);
});

test("an open value picker closes when another row or the page is used", async ({
  page,
}) => {
  const browse = await openBrowse(page);
  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");
  const stateRow = rows.nth(1);
  const statePicker = stateRow.getByRole("group", { name: "Choose states" });
  const importanceRow = rows.nth(2);

  await stateRow.getByTestId("browse-filter-edit-values").click();
  await expect(statePicker).toBeVisible();
  await importanceRow.getByLabel("Importance tier").click();
  await expect(statePicker).toHaveCount(0);

  await stateRow.getByTestId("browse-filter-edit-values").click();
  await expect(statePicker).toBeVisible();
  await browse.getByLabel("Search cards").click();
  await expect(statePicker).toHaveCount(0);
});

test("the term picker keeps one Include row per term and allows a donut", async ({
  page,
}) => {
  const browse = await openBrowse(page);
  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");
  await expect(rows).toHaveCount(3);

  await strip.getByTestId("browse-filter-add-row").click();
  await expect(rows).toHaveCount(4);
  const extra = rows.nth(3);
  const term = extra.getByTestId("browse-filter-term");
  await expect(term.locator('option[value="deck"]')).toBeDisabled();
  await expect(term.locator('option[value="importance"]')).toBeDisabled();

  // An Exclude row of the same term is allowed for a donut.
  await extra.getByTestId("browse-filter-mode").click();
  await expect(extra.getByTestId("browse-filter-mode")).toHaveText("Exclude");
  await term.selectOption("deck");
  await expect(term).toHaveValue("deck");
  await expect(term.locator('option[value="deck"]')).toBeEnabled();

  // ...but it cannot become a second Include row.
  await extra.getByTestId("browse-filter-mode").click();
  await expect(extra.getByTestId("browse-filter-mode")).toHaveText("Exclude");
  await expect(
    strip.getByText("Deck is already included. Edit that row instead."),
  ).toBeVisible();

  await extra.getByTestId("browse-filter-remove").click();
  await expect(rows).toHaveCount(3);
});

test("RSD row filters null estimates, persists, and sorts with a date", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const tag = `rsd-${stamp}`;
  const studiedFront = `RSD studied ${stamp}`;
  const newFront = `RSD new ${stamp}`;
  const deck = ((await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>)[0]!;

  const create = async (front: string): Promise<string> => {
    const response = await request.post("/v1/notes", {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front, back: "A" },
        tags: [tag],
      },
    });
    expect(response.ok()).toBeTruthy();
    const body = (await response.json()) as {
      cards: Array<{ card_id: string }>;
    };
    return body.cards[0]!.card_id;
  };
  const studiedCard = await create(studiedFront);
  await create(newFront);

  // One review gives the card a stability, so it has an RSD estimate.
  const started = await request.post("/v1/sessions", {
    data: {
      filtered: true,
      scope: { card_ids: [studiedCard], include_new: true },
      settings: { randomization_mode: "off" },
      seed: 21,
    },
  });
  expect(started.ok()).toBeTruthy();
  const sessionId = ((await started.json()) as {
    session: { session_id: string };
  }).session.session_id;
  await reviewCard(request, sessionId, studiedCard, 3);
  await request.post(`/v1/sessions/${sessionId}/end`, {
    data: { reason: "manual" },
  });

  const browse = await openBrowse(page);
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.getByText(studiedFront)).toBeVisible();
  await expect(browse.getByText(newFront)).toBeVisible();

  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");
  await strip.getByTestId("browse-filter-add-row").click();
  const rsdRow = rows.last();
  await rsdRow.getByTestId("browse-filter-term").selectOption("rsd");
  const date = rsdRow.getByTestId("browse-filter-rsd-date");
  await expect(date).not.toHaveValue("");
  await date.fill("2031-01-01");
  await rsdRow.getByTestId("browse-filter-rsd-min").fill("0");
  await strip.getByTestId("browse-filter-apply").click();

  // Include with a present date keeps studied cards and excludes New cards.
  await expect(browse.getByText(studiedFront)).toBeVisible();
  await expect(browse.getByText(newFront)).toHaveCount(0);

  // The RSD column is hidden until enabled, then shows the value.
  await browse.getByTestId("browse-menu").click();
  await browse.getByRole("menuitem", { name: "View" }).click();
  await browse.getByRole("menuitem", { name: "Columns", exact: false }).click();
  await browse
    .getByRole("menuitemcheckbox", { name: "RSD (Recall at date)" })
    .click();
  const rsdHeader = browse.getByRole("columnheader", {
    name: /RSD \(Recall at date\)/,
  });
  await expect(rsdHeader).toBeVisible();
  await expect(browse.getByText(/\d+\.\d{2}%/)).toBeVisible();

  // Sorting is offered only while a date is applied.
  await rsdHeader.getByRole("button").click();
  await expect(rsdHeader).toHaveAttribute("aria-sort", "ascending");

  // Exclude matches the New card, which has no estimate.
  await rsdRow.getByTestId("browse-filter-mode").click();
  await expect(rsdRow.getByTestId("browse-filter-mode")).toHaveText("Exclude");
  await strip.getByTestId("browse-filter-apply").click();
  await expect(browse.getByText(newFront)).toBeVisible();
  await expect(browse.getByText(studiedFront)).toHaveCount(0);

  // Clear removes the RSD condition with the rows.
  await strip.getByTestId("browse-filter-clear").click();
  await expect(browse.getByText(studiedFront)).toBeVisible();
  await expect(browse.getByText(newFront)).toBeVisible();

  // The RSD date survives a reload as a draft row. Clear leaves no rows, so
  // start a fresh one first.
  await strip.getByTestId("browse-filter-add-row").click();
  const rsdDraft = rows.last();
  await rsdDraft.getByTestId("browse-filter-term").selectOption("rsd");
  await rsdDraft.getByTestId("browse-filter-rsd-date").fill("2032-02-02");
  await rsdDraft.getByTestId("browse-filter-rsd-min").fill("0");
  await strip.getByTestId("browse-filter-apply").click();
  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded).toBeVisible();
  const reloadedStrip = await openStrip(reloaded);
  await expect(
    reloadedStrip.getByTestId("browse-filter-rsd-date").last(),
  ).toHaveValue("2032-02-02");
});

test("the first filter row removes with four rows present", async ({ page }) => {
  const browse = await openBrowse(page);
  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");
  await expect(rows).toHaveCount(3);

  await rows.nth(0).getByTestId("browse-filter-term").selectOption("tag");
  await page.keyboard.press("Escape");
  await strip.getByTestId("browse-filter-add-row").click();
  await expect(rows).toHaveCount(4);

  await rows.nth(0).getByTestId("browse-filter-remove").click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).getByTestId("browse-filter-term")).not.toHaveValue(
    "tag",
  );
});

test("deleting every row keeps an empty builder and Apply clears the row filter", async ({
  page,
}) => {
  const browse = await openBrowse(page);
  const search = browse.getByLabel("Search cards");
  const strip = await openStrip(browse);
  const rows = strip.getByTestId("browse-filter-row");
  await expect(rows).toHaveCount(3);

  // Apply a state filter so the empty builder has a fragment to clear.
  await rows.nth(1).getByTestId("browse-filter-edit-values").click();
  await strip
    .getByRole("group", { name: "Choose states" })
    .getByRole("checkbox", { name: "Review" })
    .check();
  await page.keyboard.press("Escape");
  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).toHaveValue(/is:review/);

  for (let index = 0; index < 3; index += 1) {
    await rows.nth(0).getByTestId("browse-filter-remove").click();
  }
  await expect(rows).toHaveCount(0);
  await expect(strip.getByTestId("browse-filter-empty")).toBeVisible();
  await expect(strip.getByTestId("browse-filter-add-row")).toBeVisible();
  await expect(strip.getByTestId("browse-filter-apply")).toBeEnabled();

  await strip.getByTestId("browse-filter-apply").click();
  await expect(search).not.toHaveValue(/is:review/);

  // The empty draft survives a reload instead of re-seeding the defaults.
  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded).toBeVisible();
  const reloadedStrip = await openStrip(reloaded);
  await expect(reloadedStrip.getByTestId("browse-filter-row")).toHaveCount(0);
  await expect(reloadedStrip.getByTestId("browse-filter-empty")).toBeVisible();

  // + Add row still starts a fresh row; Clear empties it again.
  await reloadedStrip.getByTestId("browse-filter-add-row").click();
  await expect(reloadedStrip.getByTestId("browse-filter-row")).toHaveCount(1);
  await reloadedStrip.getByTestId("browse-filter-clear").click();
  await expect(reloadedStrip.getByTestId("browse-filter-row")).toHaveCount(0);
});

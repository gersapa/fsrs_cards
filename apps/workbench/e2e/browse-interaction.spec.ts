import { expect, test, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { dismissReviewSummary } from "./support/review";
import { reviewCard, startSession } from "./support/sessions";


interface SeededNote {
  noteId: string;
  cardId: string;
}

/**
 * One deck with four basic notes, addressed by a unique deck path so the table
 * always contains exactly these rows.
 */
async function seed(
  request: import("@playwright/test").APIRequestContext,
): Promise<{ deckName: string; deckId: string; notes: SeededNote[] }> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `Interaction-${Date.now()}`;
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deckId = ((await deckResponse.json()) as { deck_id: string }).deck_id;

  const notes: SeededNote[] = [];
  for (const letter of ["A", "B", "C", "D"]) {
    const response = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front: `${deckName} ${letter}`, back: `Answer ${letter}` },
      },
    });
    expect(response.ok()).toBeTruthy();
    const note = (await response.json()) as {
      note_id: string;
      cards: Array<{ card_id: string }>;
    };
    notes.push({ noteId: note.note_id, cardId: note.cards[0]!.card_id });
  }
  return { deckName, deckId, notes };
}

async function openBrowse(page: Page, deckName: string) {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(4);
  return browse;
}

const selectionText = (page: Page) =>
  page.getByTestId("browse-selection").locator("span").first();

/** The one-active-session rule would otherwise leak into later specs. */
async function endAllSessions(
  request: import("@playwright/test").APIRequestContext,
): Promise<void> {
  const response = await request.get(`/v1/sessions?limit=200`);
  if (!response.ok()) {
    return;
  }
  const sessions = (await response.json()) as Array<{
    session_id: string;
    status: string;
  }>;
  for (const session of sessions) {
    if (session.status === "active" || session.status === "paused") {
      await request.post(`/v1/sessions/${session.session_id}/end`, {
        data: { reason: "manual" },
      });
    }
  }
}

test("the table navigates, extends, and selects rows from the keyboard", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");

  await rows.nth(0).click();
  await expect(rows.nth(0)).toHaveAttribute("tabindex", "0");
  for (const index of [1, 2, 3]) {
    await expect(rows.nth(index)).toHaveAttribute("tabindex", "-1");
  }

  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("Shift+ArrowDown");
  await expect(rows.nth(2)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(selectionText(page)).toContainText("2 of 4");

  await page.keyboard.press("Control+ArrowDown");
  await expect(rows.nth(3)).toBeFocused();
  await expect(selectionText(page)).toContainText("2 of 4");

  await page.keyboard.press("Home");
  await expect(rows.nth(0)).toBeFocused();
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("End");
  await expect(rows.nth(3)).toBeFocused();
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("Control+a");
  await expect(selectionText(page)).toContainText("4 of 4");

  await page.keyboard.press("Escape");
  await expect(selectionText(page)).toContainText("0 of 4");
  await expect(rows.nth(3)).toBeFocused();

  await page.keyboard.press(" ");
  await expect(selectionText(page)).toContainText("1 of 4");
  await expect(rows.nth(3)).toHaveAttribute("aria-selected", "true");
});

test("ctrl-click and shift-click select separated rows and ranges", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");

  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Control"] });
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "false");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(selectionText(page)).toContainText("2 of 4");

  await rows.nth(0).click({ modifiers: ["Control"] });
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("Escape");
  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Shift"] });
  await expect(selectionText(page)).toContainText("3 of 4");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
});

test("the right-click menu acts on the selection", async ({ page, request }) => {
  const { deckName, notes } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  // Right-clicking an unselected row selects it and opens the menu.
  await rows.nth(1).click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(selectionText(page)).toContainText("1 of 4");
  await expect(menu.getByRole("menuitem", { name: "Edit note" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Suspend", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Bury", exact: true })).toBeVisible();

  await menu.getByRole("menuitem", { name: "Flag", exact: true }).click();
  const blue = menu.getByRole("menuitemradio", { name: "Blue", exact: true });
  await expect(blue).toBeVisible();
  await blue.click();
  await expect(page.getByText("Flag set on 1 card.")).toBeVisible();
  const flag = (await (
    await request.get(`/v1/cards/${notes[1]!.cardId}/flag`)
  ).json()) as { flag: number };
  expect(flag.flag).toBe(4);

  // A right-click inside the selection keeps it, and the action covers it.
  await page.keyboard.press("Escape");
  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Control"] });
  await rows.nth(2).click({ button: "right" });
  await expect(selectionText(page)).toContainText("2 of 4");
  await menu.getByRole("menuitem", { name: "Suspend", exact: true }).click();
  await expect(page.getByText("2 cards updated.")).toBeVisible();
  for (const index of [0, 2]) {
    const suspension = (await (
      await request.get(`/v1/cards/${notes[index]!.cardId}/suspension`)
    ).json()) as { suspended: boolean };
    expect(suspension.suspended).toBe(true);
  }

  // Outside clicks close the menu.
  await rows.nth(1).click({ button: "right" });
  await expect(menu).toBeVisible();
  await browse.getByLabel("Search cards").click();
  await expect(menu).toHaveCount(0);
});

test("Review now studies the selection without a session", async ({
  page,
  request,
}) => {
  const { deckName, deckId, notes } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  try {
    await rows.nth(0).click();
    await rows.nth(1).click({ modifiers: ["Control"] });
    await rows.nth(1).click({ button: "right" });
    await expect(selectionText(page)).toContainText("2 of 4");
    await menu.getByRole("menuitem", { name: "Review" }).click();
    await menu.getByRole("menuitem", { name: "Standard" }).click();

    // The ad-hoc queue focuses Review and shows its summary first.
    const review = page.getByTestId("review-panel");
    await expect(review).toBeVisible();
    await dismissReviewSummary(page);
    await expect(review.getByTestId("review-adhoc-mode")).toContainText(
      "Ad-hoc review",
    );
    await expect(review.getByRole("button", { name: "Pause" })).toHaveCount(0);
    await expect(
      review.getByText(new RegExp(`${deckName} [A-D]`)).first(),
    ).toBeVisible();
    // Other tests in this worker may have sessions; only this deck and these
    // cards must stay outside the session store.
    const sessions = (await (await request.get("/v1/sessions")).json()) as Array<{
      scope?: { deck_ids?: string[]; card_ids?: string[] };
    }>;
    const cardIds = new Set(notes.map((note) => note.cardId));
    expect(
      sessions.some(
        (session) =>
          session.scope?.deck_ids?.includes(deckId) === true ||
          session.scope?.card_ids?.some((id) => cardIds.has(id)) === true,
      ),
    ).toBe(false);
  } finally {
    await endAllSessions(request);
  }
});

test("the row menu opens and closes from the keyboard", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  await rows.nth(0).click();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Review" })).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(menu.getByRole("menuitem", { name: "Standard" })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Forced" })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitem", { name: "Cram (practice)" }),
  ).toBeFocused();

  await page.keyboard.press("ArrowLeft");
  await expect(menu.getByRole("menuitem", { name: "Review" })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Edit note" })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitem", { name: "Edit in Notes panel" }),
  ).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(rows.nth(0)).toBeFocused();
});

test("the menu marks, copies, resets, and shows card info", async ({
  page,
  request,
}) => {
  const { deckName, notes } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  // Mark the first note.
  await rows.nth(0).click();
  await rows.nth(0).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Mark notes" }).click();
  await expect(page.getByText("Marked 1 note.")).toBeVisible();
  const marked = (await (
    await request.get(`/v1/notes/${notes[0]!.noteId}`)
  ).json()) as { tags: string[] };
  expect(marked.tags).toContain("marked");

  // Card info is read-only and closes.
  await rows.nth(0).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Card info" }).click();
  const info = page.getByRole("dialog", { name: "Card info" });
  await expect(info).toBeVisible();
  await expect(info).toContainText("New");
  await info.getByRole("button", { name: "Close", exact: true }).click();
  await expect(info).toHaveCount(0);

  // Create copy adds one note in the same deck.
  await rows.nth(1).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Create copy" }).click();
  await expect(page.getByText("Note copied.")).toBeVisible();

  // Reset confirms and clears the card's scheduling.
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Reset 1 card");
    void dialog.accept();
  });
  await rows.nth(0).click();
  await rows.nth(0).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Reset cards…" }).click();
  await expect(page.getByText("1 card reset.")).toBeVisible();
});

test("the browser starts with the metric columns and a header chooser", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);

  for (const name of [
    "Sort Field",
    "Decks",
    "Importance",
    "Desired Retention",
    "Next Repetition (Due)",
    "Interval",
    "Last Repetition",
    "First Repetition",
    "Repetitions",
    "Reviews",
    "Lapses",
    "Postponed",
    "Retrievability",
    "Difficulty",
    "Stability",
  ]) {
    await expect(
      browse.getByRole("columnheader", { name, exact: true }),
    ).toBeVisible();
  }
  await expect(
    browse.getByRole("columnheader", { name: "Easyness derived" }),
  ).toHaveCount(0);
  await expect(
    browse.getByRole("columnheader", { name: "Time average" }),
  ).toHaveCount(0);

  // New cards have no scheduled due: the Due cell shows an em dash, never New.
  const dueIndex = await browse
    .getByRole("columnheader")
    .evaluateAll((nodes) =>
      nodes.findIndex(
        (node) =>
          node.getAttribute("aria-label") === "Next Repetition (Due)",
      ),
    );
  expect(dueIndex).toBeGreaterThanOrEqual(0);
  await expect(
    browse.locator("tbody tr").first().locator("td").nth(dueIndex),
  ).toHaveText("—");

  await browse
    .getByRole("columnheader", { name: "Sort Field", exact: true })
    .click({ button: "right" });
  const chooser = page.getByTestId("browse-column-menu");
  await expect(chooser).toBeVisible();
  const sortField = chooser.getByRole("menuitemcheckbox", {
    name: "Sort Field",
    exact: true,
  });
  await expect(sortField).toBeEnabled();
  await sortField.click();
  await expect(
    browse.getByRole("columnheader", { name: "Sort Field", exact: true }),
  ).toHaveCount(0);
  await sortField.click();
  await expect(
    browse.getByRole("columnheader", { name: "Sort Field", exact: true }),
  ).toBeVisible();
  await chooser
    .getByRole("menuitemcheckbox", { name: "Back", exact: true })
    .click();
  await expect(
    browse.getByRole("columnheader", { name: "Back", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toHaveCount(0);
});

test("the Due column switches between date and days without changing width", async ({
  page,
  request,
}) => {
  const { deckName, notes } = await seed(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
  }>;
  const deckId = decks.find((deck) => deck.name === deckName)!.deck_id;
  const sessionId = await startSession(request, deckId);
  await reviewCard(request, sessionId, notes[0]!.cardId, 3);
  const daysPattern = /^-?\d+(\.\d+)? (d|mo|y)$/;
  try {
    const browse = await openBrowse(page, deckName);
    const dueHeader = browse.getByRole("columnheader", {
      name: "Next Repetition (Due)",
      exact: true,
    });
    const widthBefore = (await dueHeader.boundingBox())!.width;
    const dueIndex = await browse
      .getByRole("columnheader")
      .evaluateAll((nodes) =>
        nodes.findIndex(
          (node) =>
            node.getAttribute("aria-label") === "Next Repetition (Due)",
        ),
      );
    expect(dueIndex).toBeGreaterThanOrEqual(0);
    const dueCell = browse
      .locator("tbody tr", { hasText: `${deckName} A` })
      .locator("td")
      .nth(dueIndex);
    const dateText = (await dueCell.textContent())!.trim();
    expect(dateText).not.toBe("—");
    expect(dateText).not.toMatch(daysPattern);
    // The exact instant lives in the cell tooltip, not the one-line text.
    expect((await dueCell.getAttribute("title")) ?? "").toMatch(
      /\d{1,2}:\d{2}/,
    );

    await dueHeader.click({ button: "right" });
    const chooser = page.getByTestId("browse-column-menu");
    await expect(
      chooser.getByRole("menuitemradio", { name: "Due.date" }),
    ).toHaveAttribute("aria-checked", "true");
    await chooser.getByRole("menuitemradio", { name: "Due.days" }).click();
    await page.keyboard.press("Escape");

    const daysText = (await dueCell.textContent())!.trim();
    expect(daysText).toMatch(daysPattern);
    // Day mode reuses the date-mode measurement, so the width does not move.
    expect(
      Math.abs((await dueHeader.boundingBox())!.width - widthBefore),
    ).toBeLessThanOrEqual(1);

    // The choice survives a reload.
    const reloaded = await openBrowse(page, deckName);
    const reloadedCell = reloaded
      .locator("tbody tr", { hasText: `${deckName} A` })
      .locator("td")
      .nth(dueIndex);
    await expect(reloadedCell).toHaveText(daysText);
    await reloaded
      .getByRole("columnheader", {
        name: "Next Repetition (Due)",
        exact: true,
      })
      .click({ button: "right" });
    const reloadedChooser = page.getByTestId("browse-column-menu");
    await expect(
      reloadedChooser.getByRole("menuitemradio", { name: "Due.days" }),
    ).toHaveAttribute("aria-checked", "true");

    // Back to the default date mode.
    await reloadedChooser
      .getByRole("menuitemradio", { name: "Due.date" })
      .click();
    await page.keyboard.press("Escape");
    const restored = (await reloadedCell.textContent())!.trim();
    expect(restored).not.toMatch(daysPattern);
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("the Importance column switches between labels and values without changing width", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const importanceHeader = browse.getByRole("columnheader", {
    name: "Importance",
    exact: true,
  });
  const widthBefore = (await importanceHeader.boundingBox())!.width;
  const importanceIndex = await browse
    .getByRole("columnheader")
    .evaluateAll((nodes) =>
      nodes.findIndex(
        (node) => node.getAttribute("aria-label") === "Importance",
      ),
    );
  expect(importanceIndex).toBeGreaterThanOrEqual(0);
  const firstCell = browse
    .locator("tbody tr")
    .first()
    .locator("td")
    .nth(importanceIndex);
  await expect(firstCell).toHaveText("Testable");

  await importanceHeader.click({ button: "right" });
  const chooser = page.getByTestId("browse-column-menu");
  await expect(
    chooser.getByRole("menuitemradio", { name: "Importance.labels" }),
  ).toHaveAttribute("aria-checked", "true");
  await chooser
    .getByRole("menuitemradio", { name: "Importance.values" })
    .click();
  await page.keyboard.press("Escape");
  await expect(firstCell).toHaveText("2");
  // Values reuse the label-mode measurement, so the width does not move.
  expect(
    Math.abs((await importanceHeader.boundingBox())!.width - widthBefore),
  ).toBeLessThanOrEqual(1);

  // The choice survives a reload.
  const reloaded = await openBrowse(page, deckName);
  const reloadedCell = reloaded
    .locator("tbody tr")
    .first()
    .locator("td")
    .nth(importanceIndex);
  await expect(reloadedCell).toHaveText("2");
  await reloaded
    .getByRole("columnheader", { name: "Importance", exact: true })
    .click({ button: "right" });
  const reloadedChooser = page.getByTestId("browse-column-menu");
  await expect(
    reloadedChooser.getByRole("menuitemradio", { name: "Importance.values" }),
  ).toHaveAttribute("aria-checked", "true");

  await reloadedChooser
    .getByRole("menuitemradio", { name: "Importance.labels" })
    .click();
  await page.keyboard.press("Escape");
  await expect(reloadedCell).toHaveText("Testable");
});

test("column widths drag, persist, and reset", async ({ page, request }) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const header = browse.getByRole("columnheader", {
    name: "Sort Field",
    exact: true,
  });
  const before = (await header.boundingBox())!.width;
  const handle = browse.getByRole("separator", {
    name: "Resize Sort Field column",
  });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 90,
    box.y + box.height / 2,
    { steps: 6 },
  );
  await page.mouse.up();
  const after = (await header.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 40);
  const stored = await page.evaluate(() =>
    localStorage.getItem("fsrs-cards.browse.column-widths.v1"),
  );
  expect(stored).toContain("sort_field");

  // The same fixed width can be narrowed again before resetting.
  const wideBox = (await handle.boundingBox())!;
  await page.mouse.move(
    wideBox.x + wideBox.width / 2,
    wideBox.y + wideBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    wideBox.x + wideBox.width / 2 - 80,
    wideBox.y + wideBox.height / 2,
    { steps: 6 },
  );
  await page.mouse.up();
  expect((await header.boundingBox())!.width).toBeLessThan(after - 40);

  await handle.dblclick();
  await expect
    .poll(async () => (await header.boundingBox())!.width)
    .toBeLessThan(before + 10);
});

test("header clicks cycle ascending, descending, and no sort", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const header = browse.getByRole("columnheader", {
    name: "Decks",
    exact: true,
  });
  const button = header.getByRole("button");
  await expect(header).toHaveAttribute("aria-sort", "none");
  await button.click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await button.click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await button.click();
  await expect(header).toHaveAttribute("aria-sort", "none");
  await expect(browse.locator("tbody tr")).toHaveCount(4);
});

test("the hover thumbnail follows the pointer and fits its content", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  const rowBox = (await row.boundingBox())!;
  const pointer = { x: rowBox.x + 90, y: rowBox.y + rowBox.height / 2 };
  await page.mouse.move(pointer.x, pointer.y);
  await page.waitForTimeout(600);
  await expect(preview).toHaveCount(0);
  await expect(preview).toBeVisible({ timeout: 1500 });
  await expect(preview).toContainText(`${deckName} A`);
  await expect(preview).toContainText("Answer A");
  // The thumbnail shows the answer side only, not a separate front block.
  await expect(preview.locator('[data-preview-side="back"]')).toHaveCount(1);
  await expect(preview.locator('[data-preview-side="front"]')).toHaveCount(0);
  await expect(preview).toHaveAttribute("data-placement", "right");
  const box = (await preview.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(450);
  expect(Math.abs(box.x - (pointer.x + 20))).toBeLessThanOrEqual(2);
  expect(Math.abs(box.y - pointer.y)).toBeLessThanOrEqual(2);
  // The seeded card is short, so the frame shrinks below the 4:3 cap.
  expect(box.height).toBeLessThan(box.width * 0.75 - 2);
  await page.mouse.move(5, 5);
  await expect(preview).toHaveCount(0);
});

test("the row thumbnail waits for the configured preview delay", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ hoverPreviewDelayMs: 2000 }),
    );
  });
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  const rowBox = (await row.boundingBox())!;
  await page.mouse.move(rowBox.x + 90, rowBox.y + rowBox.height / 2);
  await page.waitForTimeout(1000);
  await expect(preview).toHaveCount(0);
  await expect(preview).toBeVisible({ timeout: 3000 });
});

test("deleting the hovered card removes its thumbnail immediately", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const first = browse.locator("tbody tr").first();
  // Select and focus the row, then move the pointer back onto it.
  await first.click();
  await page.mouse.move(5, 5);
  const rowBox = (await first.boundingBox())!;
  const pointer = { x: rowBox.x + 90, y: rowBox.y + rowBox.height / 2 };
  await page.mouse.move(pointer.x, pointer.y);
  await expect(preview).toBeVisible({ timeout: 2000 });

  await page.keyboard.press("Delete");
  await expect(page.getByTestId("browse-delete-dialog")).toBeVisible();
  await page.getByTestId("browse-delete-confirm").click();
  // The row disappears under a stationary pointer; the preview must not wait
  // for the asynchronous page refetch.
  await expect(preview).toHaveCount(0, { timeout: 500 });

  // A later hover shows exactly one thumbnail, never the deleted card's ghost.
  await expect(browse.locator("tbody tr")).toHaveCount(3);
  await page.mouse.move(5, 5);
  const nextRow = browse.locator("tbody tr").first();
  const nextBox = (await nextRow.boundingBox())!;
  await page.mouse.move(nextBox.x + 90, nextBox.y + nextBox.height / 2);
  await expect(preview).toHaveCount(1, { timeout: 2000 });
});

test("a pending reveal is cancelled by Escape and by an activity switch", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  const rowBox = (await row.boundingBox())!;
  const pointer = { x: rowBox.x + 90, y: rowBox.y + rowBox.height / 2 };

  await page.mouse.move(pointer.x, pointer.y);
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(900);
  await expect(preview).toHaveCount(0);

  await page.mouse.move(5, 5);
  await page.mouse.move(pointer.x, pointer.y);
  await page.waitForTimeout(200);
  // Keyboard activation emits no pointerdown; the click capture listener must
  // cancel the pending reveal.
  await page.getByTestId("activity-decks").focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  await expect(preview).toHaveCount(0);
});

test("the hover thumbnail falls below or left near the right window edge", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  await page.setViewportSize({ width: 900, height: 720 });
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  const rowBox = (await row.boundingBox())!;
  const viewport = page.viewportSize()!;
  const pointer = {
    x: Math.min(rowBox.x + rowBox.width - 12, viewport.width - 12),
    y: rowBox.y + rowBox.height / 2,
  };
  await page.mouse.move(pointer.x, pointer.y);
  await expect(preview).toBeVisible({ timeout: 1500 });
  const placement = await preview.getAttribute("data-placement");
  expect(["below", "left"]).toContain(placement);
  const box = (await preview.boundingBox())!;
  if (placement === "below") {
    expect(Math.abs(box.y - (pointer.y + 20))).toBeLessThanOrEqual(2);
  } else {
    expect(
      Math.abs(box.x + box.width - (pointer.x - 20)),
    ).toBeLessThanOrEqual(2);
  }
  // It never opens above the pointer.
  expect(box.y).toBeGreaterThanOrEqual(pointer.y - 2);
  expect(box.width).toBeLessThanOrEqual(450);
});

test("opening the card editor dismisses the hover thumbnail", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  const rowBox = (await row.boundingBox())!;
  await page.mouse.move(rowBox.x + 90, rowBox.y + rowBox.height / 2);
  await expect(preview).toBeVisible({ timeout: 1500 });

  // Enter opens the editor without any pointer-down; the thumbnail must close.
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();
  await expect(preview).toHaveCount(0);
});

test("clicking a row dismisses the hover thumbnail", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  await row.hover();
  await expect(preview).toBeVisible({ timeout: 1500 });

  await row.click();
  await expect(preview).toHaveCount(0);
});

test("hovering across rows keeps a single thumbnail", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const rows = browse.locator("tbody tr");
  const first = (await rows.nth(0).boundingBox())!;
  await page.mouse.move(first.x + 90, first.y + first.height / 2);
  await expect(preview).toBeVisible({ timeout: 1500 });
  await expect(preview).toContainText(`${deckName} A`);

  const second = (await rows.nth(1).boundingBox())!;
  await page.mouse.move(second.x + 90, second.y + second.height / 2);
  await expect(preview).toContainText(`${deckName} B`, { timeout: 1500 });
  await expect(preview).toHaveCount(1);
});

test("closing the Browse pane removes the hover thumbnail", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const preview = page.getByTestId("browse-row-preview");
  const row = browse.locator("tbody tr").first();
  await row.hover();
  await expect(preview).toBeVisible({ timeout: 1500 });

  // The palette closes the last pane without a pointer-down on the row.
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByRole("textbox").fill("Close pane");
  await page.keyboard.press("Enter");

  await expect(browse).toHaveCount(0);
  await expect(preview).toHaveCount(0);
});

test("rescheduling a reviewed card from the row menu counts a postpone", async ({
  page,
  request,
}) => {
  const { deckName, notes } = await seed(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
  }>;
  const deckId = decks.find((deck) => deck.name === deckName)!.deck_id;
  const sessionId = await startSession(request, deckId);
  await reviewCard(request, sessionId, notes[0]!.cardId, 3);
  try {
    const browse = await openBrowse(page, deckName);
    const row = browse.locator("tbody tr", { hasText: `${deckName} A` });
    await row.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Card actions" });
    await menu.getByRole("menuitem", { name: "Reschedule…" }).click();
    const dialog = browse.getByRole("dialog", { name: "Reschedule card" });
    await expect(dialog).toBeVisible();
    // The dialog opens in "From history" mode; Spread lives under Target date.
    await dialog.getByRole("button", { name: "Target date" }).click();
    await expect(
      dialog.getByRole("button", { name: "Spread", exact: true }),
    ).toBeDisabled();
    const days = dialog.getByLabel("How many days from today?");
    await expect(days).toBeFocused();
    await expect(days).toHaveValue("");
    await days.fill("365");
    await expect(dialog.getByText(/1 postponed/)).toBeVisible();
    await days.press("Enter");
    await expect(browse.getByText(/Rescheduled 1 card: 1 postponed/)).toBeVisible();
    await expect(row.locator("td").nth(11)).toHaveText("1");

    // Escape cancels without changing anything.
    await row.click({ button: "right" });
    await page
      .getByRole("menu", { name: "Card actions" })
      .getByRole("menuitem", { name: "Reschedule…" })
      .click();
    const reopened = browse.getByRole("dialog", { name: "Reschedule card" });
    await expect(reopened).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reopened).toHaveCount(0);
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("metric columns narrow to their character minimums", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);

  const retention = browse.getByRole("columnheader", {
    name: "Desired Retention",
    exact: true,
  });
  const retentionHandle = browse.getByRole("separator", {
    name: "Resize Desired Retention column",
  });
  const retentionMin = Number(
    await retentionHandle.getAttribute("aria-valuemin"),
  );
  await retentionHandle.focus();
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect
    .poll(async () => Number(await retentionHandle.getAttribute("aria-valuenow")))
    .toBe(retentionMin);
  expect((await retention.boundingBox())!.width).toBeLessThanOrEqual(
    retentionMin + 1,
  );

  await browse
    .getByRole("columnheader", { name: "Sort Field", exact: true })
    .click({ button: "right" });
  const chooser = page.getByTestId("browse-column-menu");
  await chooser
    .getByRole("menuitemcheckbox", { name: "Easyness derived", exact: true })
    .click();
  await page.keyboard.press("Escape");

  const easyness = browse.getByRole("columnheader", {
    name: "Easyness derived",
    exact: true,
  });
  await expect(easyness).toBeVisible();
  const easynessHandle = browse.getByRole("separator", {
    name: "Resize Easyness derived column",
  });
  await easynessHandle.focus();
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  expect((await easyness.boundingBox())!.width).toBeLessThanOrEqual(48);
});

test("content-aware minima keep values visible and Sort Field stays narrow", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);

  // The deck breadcrumb is wider than the plain 6ch floor, so its measured
  // minimum wins; pressing ArrowLeft cannot shrink it below that.
  const decksHandle = browse.getByRole("separator", {
    name: "Resize Decks column",
  });
  const decksMin = Number(await decksHandle.getAttribute("aria-valuemin"));
  expect(decksMin).toBeGreaterThan(58);
  await decksHandle.focus();
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect
    .poll(async () => Number(await decksHandle.getAttribute("aria-valuenow")))
    .toBe(decksMin);

  // Sort Field keeps its 12ch floor even though its text is longer.
  const sortHandle = browse.getByRole("separator", {
    name: "Resize Sort Field column",
  });
  expect(Number(await sortHandle.getAttribute("aria-valuemin"))).toBe(100);
  await sortHandle.focus();
  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect
    .poll(async () => Number(await sortHandle.getAttribute("aria-valuenow")))
    .toBe(100);

  // Tags and Fields-submenu columns use a 20ch base minimum.
  await browse
    .getByRole("columnheader", { name: "Sort Field", exact: true })
    .click({ button: "right" });
  let chooser = page.getByTestId("browse-column-menu");
  await chooser
    .getByRole("menuitemcheckbox", { name: "Tags", exact: true })
    .click();
  await page.keyboard.press("Escape");
  const tagsHandle = browse.getByRole("separator", {
    name: "Resize Tags column",
  });
  expect(
    Number(await tagsHandle.getAttribute("aria-valuemin")),
  ).toBeGreaterThanOrEqual(156);

  await browse
    .getByRole("columnheader", { name: "Sort Field", exact: true })
    .click({ button: "right" });
  chooser = page.getByTestId("browse-column-menu");
  await chooser.getByRole("menuitem", { name: "Fields", exact: true }).click();
  await chooser
    .getByRole("menuitemcheckbox", { name: "front", exact: true })
    .click();
  await page.keyboard.press("Escape");
  const frontHandle = browse.getByRole("separator", {
    name: "Resize front column",
  });
  expect(
    Number(await frontHandle.getAttribute("aria-valuemin")),
  ).toBeGreaterThanOrEqual(156);
});

test("the Fields submenu adds a sortable note-field column", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);

  await browse
    .getByRole("columnheader", { name: "Sort Field", exact: true })
    .click({ button: "right" });
  const chooser = page.getByTestId("browse-column-menu");
  await chooser.getByRole("menuitem", { name: "Fields", exact: true }).click();
  await chooser
    .getByRole("menuitemcheckbox", { name: "front", exact: true })
    .click();
  await page.keyboard.press("Escape");

  const fieldHeader = browse.getByRole("columnheader", {
    name: "front",
    exact: true,
  });
  await expect(fieldHeader).toBeVisible();
  const order = await browse
    .getByRole("columnheader")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  expect(order.slice(0, 3)).toEqual(["Sort Field", "front", "Decks"]);

  const firstRow = browse.locator("tbody tr").first();
  await expect(firstRow.locator("td").nth(1)).toContainText(deckName);

  await fieldHeader.getByRole("button").click();
  await expect(fieldHeader).toHaveAttribute("aria-sort", "ascending");
});

test("every column can be removed and the empty state restores one", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem("fsrs-cards.browse.columns", "[]"),
  );
  await page.reload();
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");

  await expect(browse.getByText("No columns selected.")).toBeVisible();
  await browse.getByRole("button", { name: "Choose columns…" }).click();
  const chooser = page.getByTestId("browse-column-menu");
  await chooser
    .getByRole("menuitemcheckbox", { name: "Sort Field", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(
    browse.getByRole("columnheader", { name: "Sort Field", exact: true }),
  ).toBeVisible();
});

test("pinning freezes the left columns while the rest scroll under", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  await page.setViewportSize({ width: 900, height: 720 });
  const browse = await openBrowse(page, deckName);

  const deckHeader = browse.getByRole("columnheader", {
    name: "Decks",
    exact: true,
  });
  await deckHeader.click({ button: "right" });
  const chooser = page.getByTestId("browse-column-menu");
  await chooser
    .getByRole("menuitem", { name: /Pin columns through Decks/ })
    .click();

  const dueHeader = browse.getByRole("columnheader", {
    name: "Next Repetition (Due)",
    exact: true,
  });
  const deckBefore = (await deckHeader.boundingBox())!.x;
  const dueBefore = (await dueHeader.boundingBox())!.x;
  const wrap = browse.locator("table").locator("..");
  await wrap.evaluate((element) => {
    element.scrollLeft = 260;
  });
  const deckAfter = (await deckHeader.boundingBox())!.x;
  const dueAfter = (await dueHeader.boundingBox())!.x;
  expect(Math.abs(deckAfter - deckBefore)).toBeLessThan(12);
  expect(dueAfter).toBeLessThan(dueBefore - 20);
});

import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { runCommand } from "./support/commands";
import { endAllSessions } from "./support/sessions";
import type { APIRequestContext, Locator, Page } from "./fixtures/test";

interface DeckRow {
  deck_id: string;
  preset_id: string;
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as DeckRow[];
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function createCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
  back = "Overlay answer",
): Promise<void> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back },
    },
  });
  expect(created.ok()).toBeTruthy();
}

async function startSession(
  request: APIRequestContext,
  deckId: string,
): Promise<void> {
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
}

async function addCardThroughQuickAdd(
  page: Page,
  front: string,
): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: "Front" }).fill(front);
  await dialog.getByRole("textbox", { name: "Back" }).fill("Captured answer");
  await page.keyboard.press("Control+Enter");
  await expect(dialog.getByText(/Saved to/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

/** Select one phrase inside a rendered card side. */
async function selectText(root: Locator, phrase: string): Promise<void> {
  await root.evaluate((element, needle) => {
    const walker = element.ownerDocument.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
    );
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const content = node.textContent ?? "";
      const index = content.indexOf(needle);
      if (index < 0) {
        continue;
      }
      const range = element.ownerDocument.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + needle.length);
      const selection = element.ownerDocument.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
    throw new Error(`Text not found: ${needle}`);
  }, phrase);
}

test("Quick Add over Review keeps the card, answer side, and focus", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Add review ${suffix}`);
  const front = `Quick Add review card ${suffix}`;
  await createCard(request, deckId, front, "Kept answer");
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Kept answer")).toBeVisible();

  const good = review.getByRole("button", { name: /Good/ });
  await good.focus();
  await page.keyboard.press("Control+Alt+N");
  await addCardThroughQuickAdd(page, `Quick Add capture ${suffix}`);

  // The card did not advance, the answer stayed revealed, and the opener has
  // focus again.
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByText("Kept answer")).toBeVisible();
  await expect(good).toBeFocused();
  await expect(review.getByRole("button", { name: /Hard/ })).toBeVisible();
});

test("Quick Add from Browse keeps the selection and scroll position", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckName = `Quick Add browse ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const fronts: string[] = [];
  for (let index = 0; index < 30; index += 1) {
    const front = `${deckName} card ${String(index).padStart(2, "0")}`;
    fronts.push(front);
    await createCard(request, deckId, front);
  }

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");
  await expect(browse.locator("table")).toHaveAttribute("aria-rowcount", "31");

  const rows = browse.locator("tbody tr");
  await rows.nth(2).click();
  const selectedCardId = await rows.nth(2).getAttribute("data-card-id");
  expect(selectedCardId).not.toBeNull();

  const wrap = browse.getByTestId("browse-table-wrap");
  const firstId = await rows.first().getAttribute("data-card-id");
  await wrap.evaluate((node) => {
    node.scrollTop = 520;
  });
  await expect
    .poll(() => rows.first().getAttribute("data-card-id"))
    .not.toBe(firstId);
  const scrollBefore = await wrap.evaluate((node) => node.scrollTop);
  expect(scrollBefore).toBeGreaterThan(0);

  await page.keyboard.press("Control+Alt+N");
  await addCardThroughQuickAdd(page, `Browse capture ${suffix}`);

  // The held refresh lands after the close; the scroll offset must survive it.
  await expect
    .poll(() => wrap.evaluate((node) => node.scrollTop))
    .toBe(scrollBefore);

  // The selection is logical (card id), so reveal the row again to check it.
  await wrap.evaluate((node) => {
    node.scrollTop = 0;
  });
  await expect(
    browse.locator(`tbody tr[data-card-id="${selectedCardId}"]`),
  ).toHaveAttribute("aria-selected", "true");
});

test("Quick Add stacks over another modal and Escape closes only it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await browse.getByTestId("browse-filter-toggle").click();
  await browse.getByTestId("browse-filter-saved").click();
  const manager = page.getByRole("dialog", { name: "Saved filters" });
  await expect(manager).toBeVisible();

  await page.keyboard.press("Control+Alt+N");
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();
  await expect(manager).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(manager).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(manager).toHaveCount(0);
});

test("Quick Add opens from a focused text field and returns focus", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill(`Typing capture ${Date.now()}`);
  await front.focus();

  await page.keyboard.press("Control+Alt+N");
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await expect(front).toBeFocused();
  await expect(front).toContainText("Typing capture");
});

test("Quick Add from the Import panel leaves its step untouched", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Import / export" })
    .click();
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();
  await expect(transfer.getByTestId("import-surface")).toBeVisible();

  await page.keyboard.press("Control+Alt+N");
  await addCardThroughQuickAdd(page, `Import capture ${Date.now()}`);

  await expect(transfer).toBeVisible();
  await expect(transfer.getByTestId("import-surface")).toBeVisible();
});

test("Ctrl+Alt+N in a detached Review pane stays in that window", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Add popout ${suffix}`);
  const front = `Quick Add popout card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();

  const popupPromise = page.waitForEvent("popup");
  await runCommand(page, "Detach pane to a window");
  const popup = await popupPromise;
  const detached = popup.getByTestId("review-panel");
  await expect(detached.getByText(front)).toBeVisible();
  await detached.focus();

  await popup.keyboard.press("Control+Alt+N");
  const popupDialog = popup.getByRole("dialog", { name: "Add note" });
  await expect(popupDialog).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Add note" })).toHaveCount(0);

  await popupDialog.getByRole("textbox", { name: "Front" }).fill(
    `Popout capture ${suffix}`,
  );
  await popup.keyboard.press("Control+Enter");
  await expect(popupDialog.getByText(/Saved to/)).toBeVisible();
  await popup.keyboard.press("Escape");
  await expect(popupDialog).toHaveCount(0);

  await expect(detached.getByText(front)).toBeVisible();
  await expect(detached).toBeFocused();
});

test("Quick Add prefills the front from the selected answer text", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Add selection ${suffix}`);
  const front = `Quick Add selection card ${suffix}`;
  const answer = "The membrane controls entry";
  await createCard(request, deckId, front, answer);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(answer)).toBeVisible();

  await selectText(
    review.locator('[data-card-side="back"]').first(),
    "membrane controls",
  );
  await page.keyboard.press("Control+Alt+N");

  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();
  const question = dialog.getByRole("textbox", { name: "Front" });
  await expect(question).toHaveValue("membrane controls");
  const notice = dialog.getByTestId("selection-notice");
  await expect(notice).toContainText("From selection");

  await notice.getByRole("button", { name: "Clear" }).click();
  await expect(question).toHaveValue("");
  await expect(notice).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("the Review selection menu starts a Quick Note with the text", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Add menu ${suffix}`);
  const front = `Quick Add menu card ${suffix}`;
  const answer = "Mitochondria produce ATP";
  await createCard(request, deckId, front, answer);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(answer)).toBeVisible();

  await selectText(
    review.locator('[data-card-side="back"]').first(),
    "produce ATP",
  );
  await review
    .locator('[data-card-side="back"]')
    .first()
    .dispatchEvent("contextmenu", { button: 2, clientX: 40, clientY: 40 });

  const menu = page.getByTestId("review-selection-menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Make quick note" }).click();

  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Front" })).toHaveValue(
    "produce ATP",
  );
  await expect(dialog.getByLabel("Deck")).toHaveValue(deckId);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("a selection never overwrites an existing Quick Add draft", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Add draft ${suffix}`);
  const front = `Quick Add draft card ${suffix}`;
  const answer = "Draft selection source";
  await createCard(request, deckId, front, answer);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(answer)).toBeVisible();

  await page.getByTestId("add-note-shortcut").click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  const question = dialog.getByRole("textbox", { name: "Front" });
  await question.fill("Draft question");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await selectText(
    review.locator('[data-card-side="back"]').first(),
    "selection source",
  );
  await page.keyboard.press("Control+Alt+N");
  await expect(question).toHaveValue("Draft question");

  const notice = dialog.getByTestId("selection-notice");
  await expect(notice).toContainText("Selection ready");
  await notice.getByRole("button", { name: "Insert" }).click();
  const value = await question.inputValue();
  expect(value).toContain("Draft question");
  expect(value).toContain("selection source");
  await expect(notice).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

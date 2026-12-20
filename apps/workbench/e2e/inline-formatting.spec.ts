import { expect, test, type APIRequestContext, type Page } from "./fixtures/test";

import { openActivityPanel, selectActivity } from "./support/activity";
import { setReviewPause } from "./support/review";
import {
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

interface CreatedNote {
  note_id: string;
  cards: Array<{ card_id: string }>;
}

async function selectText(
  page: Page,
  rootSelector: string,
  text: string,
): Promise<void> {
  await page.evaluate(
    ({ rootSelector, text: target }) => {
      const root = document.querySelector(rootSelector);
      if (root === null) {
        throw new Error(`missing root ${rootSelector}`);
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Text | null = null;
      let offset = -1;
      while (walker.nextNode()) {
        const candidate = walker.currentNode;
        if (candidate instanceof Text) {
          const index = candidate.data.indexOf(target);
          if (index !== -1) {
            node = candidate;
            offset = index;
            break;
          }
        }
      }
      if (node === null || offset < 0) {
        throw new Error(`text not found: ${target}`);
      }
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + target.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    { rootSelector, text },
  );
}

async function contextMenuSelection(page: Page): Promise<void> {
  await page.evaluate(() => {
    const selection = window.getSelection();
    if (selection === null || selection.rangeCount === 0) {
      throw new Error("no selection");
    }
    const container = selection.getRangeAt(0).startContainer;
    const element =
      container.nodeType === Node.ELEMENT_NODE
        ? (container as Element)
        : container.parentElement;
    if (element === null) {
      throw new Error("selection has no element");
    }
    element.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: 80,
        clientY: 80,
      }),
    );
  });
}

async function rightClickSelection(
  page: Page,
  rootSelector: string,
  text: string,
): Promise<void> {
  await selectText(page, rootSelector, text);
  await contextMenuSelection(page);
}

/** Click just before a character inside the first text node containing `text`. */
async function clickTextChar(
  page: Page,
  rootSelector: string,
  text: string,
  charOffset: number,
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(
    ({ rootSelector, text, charOffset }) => {
      const root = document.querySelector(rootSelector);
      if (root === null) {
        throw new Error(`missing root ${rootSelector}`);
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Text | null = null;
      let offset = -1;
      while (walker.nextNode()) {
        const candidate = walker.currentNode;
        if (candidate instanceof Text) {
          const index = candidate.data.indexOf(text);
          if (index !== -1) {
            node = candidate;
            offset = index;
            break;
          }
        }
      }
      if (node === null || offset < 0) {
        throw new Error(`text not found: ${text}`);
      }
      const range = document.createRange();
      range.setStart(node, offset + charOffset);
      range.setEnd(node, offset + charOffset + 1);
      const rect = range.getBoundingClientRect();
      return {
        x: rect.left + Math.min(1, rect.width / 4),
        y: rect.top + rect.height / 2,
      };
    },
    { rootSelector, text, charOffset },
  );
  await page.mouse.click(point.x, point.y);
  return point;
}

async function createNote(
  request: APIRequestContext,
  deckId: string,
  front: string,
  back: string,
): Promise<CreatedNote> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back },
    },
  });
  expect(created.ok()).toBeTruthy();
  return (await created.json()) as CreatedNote;
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

test("selecting Review text formats the field in place without losing the card state", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Inline format ${stamp}`);
  const note = await createNote(
    request,
    deckId,
    "Aquagenic pruritus (itching).",
    "Answer text",
  );
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText("Aquagenic pruritus");

  // Bold on the question side through the composed right-click menu.
  await rightClickSelection(page, '[data-card-side="front"]', "Aquagenic pruritus");
  const composed = page.getByTestId("review-selection-menu");
  await expect(composed).toBeVisible();
  const controls = composed.getByTestId("selection-format-controls");
  await expect(controls).toBeVisible();
  await expect(controls.getByRole("button", { name: "Bold", exact: true })).toBeVisible();
  await expect(controls.getByRole("button", { name: "Highlight orange" })).toBeVisible();
  await expect(composed.getByRole("menuitem", { name: "Make quick note" })).toBeVisible();
  await expect(composed.getByRole("menuitem", { name: "Copy" })).toBeVisible();
  await controls.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(composed).toHaveCount(0);
  await expect(front.locator("b")).toHaveText("Aquagenic pruritus");
  // Still on the question side, not revealed by the edit.
  await expect(
    review.getByRole("button", { name: "Show answer" }),
  ).toBeVisible();

  const afterBold = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(afterBold.fields.front).toBe(
    "<b>Aquagenic pruritus</b> (itching).",
  );
  expect(afterBold.fields.back).toBe("Answer text");

  // Highlight on the answer side through the same composed menu.
  await review.getByRole("button", { name: "Show answer" }).click();
  const back = review.locator('[data-card-side="back"]');
  await expect(back).toContainText("Answer text");
  await rightClickSelection(page, '[data-card-side="back"]', "Answer text");
  await expect(composed).toBeVisible();
  await controls.getByRole("button", { name: "Highlight orange" }).click();
  await expect(composed).toHaveCount(0);
  await expect(back.locator("mark.hl-orange")).toHaveText("Answer text");
  // The answer stays revealed and the ratings stay on screen.
  await expect(back).toBeVisible();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();

  const afterHighlight = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(afterHighlight.fields.back).toBe(
    '<mark class="hl-orange">Answer text</mark>',
  );
  const active = (await (
    await request.get(`/v1/sessions/active`)
  ).json()) as { session?: { status: string } };
  expect(active.session?.status).toBe("active");
});

test("superscript, subscript, and study symbols save through the Review menu", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Inline science ${stamp}`);
  const frontText = "H2O rises";
  const backText = "velocity v7 falls";
  const note = await createNote(request, deckId, frontText, backText);
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText(frontText);

  // Superscript the digit.
  await rightClickSelection(page, '[data-card-side="front"]', "2");
  const composed = page.getByTestId("review-selection-menu");
  await expect(composed).toBeVisible();
  const controls = composed.getByTestId("selection-format-controls");
  await controls
    .getByRole("button", { name: "Superscript", exact: true })
    .click();
  await expect(composed).toHaveCount(0);
  await expect(front.locator("sup")).toHaveText("2");
  let saved = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(saved.fields.front).toBe("H<sup>2</sup>O rises");

  // Replace selected text with a study symbol from the grid below highlights.
  await rightClickSelection(page, '[data-card-side="front"]', "rises");
  await expect(composed).toBeVisible();
  const symbolControls = composed.getByTestId("selection-symbol-controls");
  await expect(symbolControls).toBeVisible();
  await symbolControls
    .getByRole("button", { name: "Up arrow (increase)" })
    .click();
  await expect(composed).toHaveCount(0);
  await expect(front).toContainText("H2O ↑");
  saved = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(saved.fields.front).toBe("H<sup>2</sup>O ↑");
  // Still on the question side, not revealed by the edits.
  await expect(
    review.getByRole("button", { name: "Show answer" }),
  ).toBeVisible();

  // Subscript the digit on the answer side.
  await review.getByRole("button", { name: "Show answer" }).click();
  const back = review.locator('[data-card-side="back"]');
  await expect(back).toContainText(backText);
  await rightClickSelection(page, '[data-card-side="back"]', "7");
  await expect(composed).toBeVisible();
  const backControls = composed.getByTestId("selection-format-controls");
  await backControls
    .getByRole("button", { name: "Subscript", exact: true })
    .click();
  await expect(composed).toHaveCount(0);
  await expect(back.locator("sub")).toHaveText("7");
  saved = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(saved.fields.back).toBe("velocity v<sub>7</sub> falls");
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
});

test("clicking rendered Review text places a caret and inserts a study symbol", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Caret symbol ${stamp}`);
  const note = await createNote(
    request,
    deckId,
    "glucose rises",
    "pressure falls",
  );
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText("glucose rises");

  // Click before "rises" to place a bare caret; no menu opens on click.
  const point = await clickTextChar(
    page,
    '[data-card-side="front"]',
    "glucose rises",
    8,
  );
  await expect(page.getByTestId("caret-marker")).toBeVisible();
  const caretMenu = page.getByTestId("review-caret-symbol-menu");
  await expect(caretMenu).toHaveCount(0);

  // Right-clicking the bare caret opens the symbols-only palette.
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(caretMenu).toBeVisible();
  const symbols = caretMenu.getByTestId("caret-symbol-controls");
  await expect(symbols).toBeVisible();
  await expect(caretMenu.getByRole("button", { name: "Bold" })).toHaveCount(0);
  await expect(
    caretMenu.getByRole("button", { name: "Highlight" }),
  ).toHaveCount(0);
  await symbols
    .getByRole("button", { name: "Up arrow (increase)" })
    .click();
  await expect(caretMenu).toHaveCount(0);
  await expect(page.getByTestId("caret-marker")).toHaveCount(0);
  await expect(front).toContainText("glucose ↑rises");

  const saved = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(saved.fields.front).toBe("glucose ↑rises");
  expect(saved.fields.back).toBe("pressure falls");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("Backspace, Delete, and Escape act on the Review caret", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Caret delete ${stamp}`);
  const note = await createNote(
    request,
    deckId,
    "abcd efgh",
    "pressure falls",
  );
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText("abcd efgh");

  // Click before "efgh" (after the space) and delete the preceding space.
  await clickTextChar(page, '[data-card-side="front"]', "abcd efgh", 5);
  const marker = page.getByTestId("caret-marker");
  await expect(marker).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(front).toContainText("abcdefgh");
  await expect
    .poll(async () => {
      const saved = (await (
        await request.get(`/v1/notes/${note.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return saved.fields.front;
    })
    .toBe("abcdefgh");
  await expect(marker).toBeVisible();
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)));
      }),
  );
  // Delete the following "e" without re-clicking.
  await page.keyboard.press("Delete");
  await expect(front).toContainText("abcdfgh");
  await expect
    .poll(async () => {
      const saved = (await (
        await request.get(`/v1/notes/${note.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return saved.fields.front;
    })
    .toBe("abcdfgh");
  await expect(marker).toBeVisible();
  // Escape deactivates the caret without leaving the card.
  await page.keyboard.press("Escape");
  await expect(marker).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("typing, word deletion, and undo/redo edit the Review caret", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Caret typing ${stamp}`);
  const note = await createNote(
    request,
    deckId,
    "alpha beta gamma",
    "pressure falls",
  );
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText("alpha beta gamma");

  const savedFront = async (): Promise<string> => {
    const saved = (await (
      await request.get(`/v1/notes/${note.note_id}`)
    ).json()) as { fields: Record<string, string | undefined> };
    return saved.fields.front ?? "";
  };

  // Click before "gamma" and type letters, a digit, and a space. Typing must
  // not trigger Review shortcuts (edit note on "e", ratings on digits, reveal
  // on Space).
  await clickTextChar(page, '[data-card-side="front"]', "alpha beta gamma", 11);
  const marker = page.getByTestId("caret-marker");
  await expect(marker).toBeVisible();
  await page.keyboard.type("delta2 ");
  await expect(front).toContainText("alpha beta delta2 gamma");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect.poll(savedFront).toBe("alpha beta delta2 gamma");

  // Separate undo steps: a word deletion, then the typing group.
  await page.waitForTimeout(600);
  await page.keyboard.press("Control+Backspace");
  await expect(front).toContainText("alpha beta gamma");
  await expect.poll(savedFront).toBe("alpha beta gamma");
  await page.keyboard.press("Control+z");
  await expect(front).toContainText("alpha beta delta2 gamma");
  await expect.poll(savedFront).toBe("alpha beta delta2 gamma");
  await page.keyboard.press("Control+z");
  await expect(front).toContainText("alpha beta gamma");
  await expect.poll(savedFront).toBe("alpha beta gamma");
  await page.keyboard.press("Control+Shift+z");
  await expect(front).toContainText("alpha beta delta2 gamma");
  await page.keyboard.press("Control+y");
  await expect(front).toContainText("alpha beta gamma");
  await expect.poll(savedFront).toBe("alpha beta gamma");

  // Forward word deletion with Ctrl+Delete and undo.
  await clickTextChar(page, '[data-card-side="front"]', "alpha beta gamma", 5);
  await expect(marker).toBeVisible();
  await page.keyboard.press("Control+Delete");
  await expect(front).toContainText("alpha gamma");
  await expect.poll(savedFront).toBe("alpha gamma");
  await page.keyboard.press("Control+z");
  await expect(front).toContainText("alpha beta gamma");
  await expect.poll(savedFront).toBe("alpha beta gamma");
  await page.keyboard.press("Escape");
  await expect(marker).toHaveCount(0);
});

test("Ctrl+Z undoes selection formatting and redo restores it", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Caret undo format ${stamp}`);
  const note = await createNote(request, deckId, "alpha beta", "pressure falls");
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText("alpha beta");

  await rightClickSelection(
    page,
    '[data-card-side="front"]',
    "beta",
  );
  const composed = page.getByTestId("review-selection-menu");
  await expect(composed).toBeVisible();
  await composed
    .getByTestId("selection-format-controls")
    .getByRole("button", { name: "Bold", exact: true })
    .click();
  await expect(front.locator("b")).toHaveText("beta");
  await expect
    .poll(async () => {
      const saved = (await (
        await request.get(`/v1/notes/${note.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return saved.fields.front;
    })
    .toBe("alpha <b>beta</b>");

  await clickTextChar(page, '[data-card-side="front"]', "alpha ", 0);
  const marker = page.getByTestId("caret-marker");
  await expect(marker).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(front).toContainText("alpha beta");
  await expect(front.locator("b")).toHaveCount(0);
  await expect
    .poll(async () => {
      const saved = (await (
        await request.get(`/v1/notes/${note.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return saved.fields.front;
    })
    .toBe("alpha beta");
  await page.keyboard.press("Control+y");
  await expect(front.locator("b")).toHaveText("beta");
  await expect
    .poll(async () => {
      const saved = (await (
        await request.get(`/v1/notes/${note.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return saved.fields.front;
    })
    .toBe("alpha <b>beta</b>");
});

test("triple-clicking a full line in Review opens the composed menu", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Inline line ${stamp}`);
  const line =
    "What is the mechanism of action potential and how does it propagate along the axon?";
  const note = await createNote(request, deckId, line, "Answer text");
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const front = page.getByTestId("review-panel").locator('[data-card-side="front"]');
  await expect(front).toContainText("mechanism");
  const box = await front.locator("p").first().boundingBox();
  if (box === null) {
    throw new Error("missing front line box");
  }
  const x = box.x + 20;
  const y = box.y + box.height / 2;
  await page.mouse.click(x, y, { clickCount: 3 });
  await expect(page.getByTestId("review-selection-menu")).toHaveCount(0);
  await expect(page.getByTestId("selection-format-controls")).toHaveCount(0);
  await page.mouse.click(x, y, { button: "right" });

  const composed = page.getByTestId("review-selection-menu");
  await expect(composed).toBeVisible();
  await expect(page.getByTestId("review-selection-menu")).toHaveCount(1);
  const controls = composed.getByTestId("selection-format-controls");
  await expect(controls).toBeVisible();
  await controls.getByRole("button", { name: "Highlight yellow" }).click();
  await expect(composed).toHaveCount(0);
  await expect(front.locator("mark.hl-yellow")).toHaveText(line);

  const saved = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(saved.fields.front).toBe(`<mark class="hl-yellow">${line}</mark>`);
});

test("selecting cloze answer text formats inside the cloze marker", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Inline cloze ${stamp}`);
  const field = `The {{c1::mitochondria}} makes ATP ${stamp}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "cloze",
      deck_id: deckId,
      fields: { text: field },
    },
  });
  expect(created.ok()).toBeTruthy();
  const note = (await created.json()) as CreatedNote;
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(/\[\.\.\.\]/)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  const back = review.locator('[data-card-side="back"]');
  await expect(back).toContainText(`The mitochondria makes ATP ${stamp}`);

  await rightClickSelection(page, '[data-card-side="back"]', "mitochondria");
  const composed = page.getByTestId("review-selection-menu");
  await expect(composed).toBeVisible();
  const controls = composed.getByTestId("selection-format-controls");
  await controls.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(composed).toHaveCount(0);
  await expect(back.locator("b")).toHaveText("mitochondria");

  const after = (await (
    await request.get(`/v1/notes/${note.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(after.fields.text).toBe(
    `The {{c1::<b>mitochondria</b>}} makes ATP ${stamp}`,
  );
});

test("formatting a selection in Focus or Theater keeps the presentation mode", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Presentation format ${stamp}`);
  const note = await createNote(
    request,
    deckId,
    `Focus format text and theater format text ${stamp}.`,
    "Answer text",
  );
  await startSession(request, deckId);

  await page.goto("/");
  const noteLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/v1/notes/${note.note_id}`) && response.ok(),
  );
  await openActivityPanel(page, "Review", "Review");
  await noteLoaded;
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText("Focus format");

  // Focus keeps the pane over the shell; formatting must not leave the mode.
  await review.focus();
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await rightClickSelection(page, '[data-card-side="front"]', "Focus format");
  const focusMenu = page.getByTestId("review-selection-menu");
  await expect(focusMenu).toBeVisible();
  const focusControls = focusMenu.getByTestId("selection-format-controls");
  await focusControls.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(focusMenu).toHaveCount(0);
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await expect(front.locator("b")).toHaveText("Focus format");

  // Theater's outside-pointer dismissal must ignore the selection menu that
  // belongs to its own review surface.
  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  await rightClickSelection(page, '[data-card-side="front"]', "theater format");
  const theaterMenu = page.getByTestId("review-selection-menu");
  await expect(theaterMenu).toBeVisible();
  const theaterControls = theaterMenu.getByTestId("selection-format-controls");
  await theaterControls
    .getByRole("button", { name: "Highlight yellow" })
    .click();
  await expect(theaterMenu).toHaveCount(0);
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  await expect(front.locator("mark.hl-yellow")).toHaveText("theater format");
});

test("selecting text on a past card in the trail formats the note in place", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Peek inline format ${stamp}`);
  const firstFront = `Peek alpha ${stamp}`;
  const secondFront = `Peek beta ${stamp}`;
  const firstAnswer = `First answer ${stamp}`;
  const secondAnswer = `Second answer ${stamp}`;
  const firstNote = await createNote(request, deckId, firstFront, firstAnswer);
  const secondNote = await createNote(
    request,
    deckId,
    secondFront,
    secondAnswer,
  );
  await startSession(request, deckId);

  await page.goto("/");
  await setReviewPause(page, true);
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  // The stream order is server-chosen; identify which note is on screen.
  await expect(front).toContainText(/Peek (alpha|beta)/);
  const shownText = (await front.textContent()) ?? "";
  const shownFirst = shownText.includes(firstFront);
  const shownFront = shownFirst ? firstFront : secondFront;
  const nextFront = shownFirst ? secondFront : firstFront;
  const shownNote = shownFirst ? firstNote : secondNote;
  const shownAnswer = shownFirst ? firstAnswer : secondAnswer;

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await review.getByTestId("review-next").click();
  await expect(review.locator('[data-card-side="front"]')).toContainText(
    nextFront,
  );
  // Let the peek shortcut listener rebind after the card advances.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.keyboard.press("ArrowLeft");
  const peek = review.getByTestId("review-peek");
  await expect(peek).toBeVisible();
  const peekCard = review.getByTestId("review-peek-card");
  const answerSide = peekCard.locator('[data-card-side="back"]');
  await expect(answerSide).toContainText(shownAnswer);
  await expect(peekCard).toContainText(shownFront);
  // Wait for the past card's note read before asking it for formatting.
  await expect(review.getByTestId("flag-button")).toBeEnabled();

  await rightClickSelection(
    page,
    '[data-testid="review-peek-card"] [data-card-side="back"]',
    shownAnswer,
  );
  const composed = page.getByTestId("review-selection-menu");
  await expect(composed).toBeVisible();
  const controls = composed.getByTestId("selection-format-controls");
  await expect(controls).toBeVisible();
  await controls.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(composed).toHaveCount(0);
  await expect(peek).toBeVisible();
  await expect(answerSide.locator("b")).toHaveText(shownAnswer);

  const saved = (await (
    await request.get(`/v1/notes/${shownNote.note_id}`)
  ).json()) as { fields: Record<string, string> };
  expect(saved.fields.back).toBe(`<b>${shownAnswer}</b>`);
  expect(saved.fields.front).toBe(shownFront);

  // The trail peek caret types inside the bold wrapper and Ctrl+Z restores it.
  await clickTextChar(
    page,
    '[data-testid="review-peek-card"] [data-card-side="back"]',
    shownAnswer,
    0,
  );
  const marker = page.getByTestId("caret-marker");
  await expect(marker).toBeVisible();
  await page.keyboard.press("x");
  await expect(answerSide.locator("b")).toHaveText(`x${shownAnswer}`);
  await expect
    .poll(async () => {
      const latest = (await (
        await request.get(`/v1/notes/${shownNote.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return latest.fields.back;
    })
    .toBe(`<b>x${shownAnswer}</b>`);
  await page.keyboard.press("Control+z");
  await expect(answerSide.locator("b")).toHaveText(shownAnswer);
  await expect
    .poll(async () => {
      const latest = (await (
        await request.get(`/v1/notes/${shownNote.note_id}`)
      ).json()) as { fields: Record<string, string> };
      return latest.fields.back;
    })
    .toBe(`<b>${shownAnswer}</b>`);
  await page.keyboard.press("Escape");
  await expect(marker).toHaveCount(0);
  await setReviewPause(page, false);
});

test("selecting document preview text saves the body immediately", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Inline document ${Date.now()}`,
      body: "Alpha beta gamma",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };

  await page.goto("/");
  await selectActivity(page, "Documents");
  await page.getByTestId(`document-item-${document.document_id}`).click();
  const preview = page.getByTestId("document-preview");
  await expect(preview).toContainText("Alpha beta gamma");

  // Selecting on the left does not open a popup; right-click opens the composed menu.
  await selectText(page, '[data-testid="document-preview"]', "beta gamma");
  await expect(page.getByTestId("document-selection-menu")).toHaveCount(0);
  await contextMenuSelection(page);
  const menu = page.getByTestId("document-selection-menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("button", { name: "Highlight yellow" }).click();
  await expect(menu).toHaveCount(0);
  await expect(preview.locator("mark.hl-yellow")).toHaveText("beta gamma");
  await expect(page.getByTestId("document-save")).toBeDisabled();

  const saved = (await (
    await request.get(`/v1/documents/${document.document_id}`)
  ).json()) as { body: string };
  expect(saved.body).toBe(
    'Alpha <mark class="hl-yellow">beta gamma</mark>',
  );

  // A symbol click replaces the selected text and saves the body too.
  await selectText(page, '[data-testid="document-preview"]', "Alpha");
  await contextMenuSelection(page);
  const symbolMenu = page.getByTestId("document-selection-menu");
  await expect(symbolMenu).toBeVisible();
  const symbolControls = symbolMenu.getByTestId("selection-symbol-controls");
  await expect(symbolControls).toBeVisible();
  await symbolControls.getByRole("button", { name: "Right arrow" }).click();
  await expect(symbolMenu).toHaveCount(0);
  await expect(preview).toContainText("→");
  const savedSymbol = (await (
    await request.get(`/v1/documents/${document.document_id}`)
  ).json()) as { body: string };
  expect(savedSymbol.body).toBe(
    '→ <mark class="hl-yellow">beta gamma</mark>',
  );
});

test("clicking document preview text places a caret and inserts a study symbol", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Caret document ${Date.now()}`,
      body: "Alpha beta gamma",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };

  await page.goto("/");
  await selectActivity(page, "Documents");
  await page.getByTestId(`document-item-${document.document_id}`).click();
  const preview = page.getByTestId("document-preview");
  await expect(preview).toContainText("Alpha beta gamma");

  // Click before "gamma" to place a bare caret, then right-click to open symbols.
  const point = await clickTextChar(
    page,
    '[data-testid="document-preview"] .fsrs-md',
    "Alpha beta gamma",
    11,
  );
  await expect(page.getByTestId("caret-marker")).toBeVisible();
  const caretMenu = page.getByTestId("document-caret-symbol-menu");
  await expect(caretMenu).toHaveCount(0);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(caretMenu).toBeVisible();
  await expect(caretMenu.getByRole("button", { name: "Bold" })).toHaveCount(0);
  await caretMenu
    .getByTestId("caret-symbol-controls")
    .getByRole("button", { name: "Multiply" })
    .click();
  await expect(caretMenu).toHaveCount(0);
  await expect(page.getByTestId("caret-marker")).toHaveCount(0);
  await expect(preview).toContainText("Alpha beta ×gamma");

  const saved = (await (
    await request.get(`/v1/documents/${document.document_id}`)
  ).json()) as { body: string };
  expect(saved.body).toBe("Alpha beta ×gamma");
  await expect(page.getByTestId("document-save")).toBeDisabled();
});

test("Backspace and Delete edit the document preview caret", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Caret delete document ${Date.now()}`,
      body: "Alpha beta gamma",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };

  await page.goto("/");
  await selectActivity(page, "Documents");
  await page.getByTestId(`document-item-${document.document_id}`).click();
  const preview = page.getByTestId("document-preview");
  await expect(preview).toContainText("Alpha beta gamma");

  await clickTextChar(
    page,
    '[data-testid="document-preview"] .fsrs-md',
    "Alpha beta gamma",
    11,
  );
  const marker = page.getByTestId("caret-marker");
  await expect(marker).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(preview).toContainText("Alpha betagamma");
  await expect(marker).toBeVisible();
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)));
      }),
  );
  await page.keyboard.press("Delete");
  await expect(preview).toContainText("Alpha betaamma");
  const saved = (await (
    await request.get(`/v1/documents/${document.document_id}`)
  ).json()) as { body: string };
  expect(saved.body).toBe("Alpha betaamma");
  await expect(page.getByTestId("document-save")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(marker).toHaveCount(0);
});

test("typing, word deletion, and undo/redo edit the document preview caret", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Caret typing document ${Date.now()}`,
      body: "Alpha beta gamma",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };

  await page.goto("/");
  await selectActivity(page, "Documents");
  await page.getByTestId(`document-item-${document.document_id}`).click();
  const preview = page.getByTestId("document-preview");
  await expect(preview).toContainText("Alpha beta gamma");

  const savedBody = async (): Promise<string> => {
    const saved = (await (
      await request.get(`/v1/documents/${document.document_id}`)
    ).json()) as { body: string };
    return saved.body;
  };

  await clickTextChar(
    page,
    '[data-testid="document-preview"] .fsrs-md',
    "Alpha beta gamma",
    11,
  );
  const marker = page.getByTestId("caret-marker");
  await expect(marker).toBeVisible();
  await page.keyboard.type("new ");
  await expect(preview).toContainText("Alpha beta new gamma");
  await expect.poll(savedBody).toBe("Alpha beta new gamma");
  await page.waitForTimeout(600);
  await page.keyboard.press("Control+Backspace");
  await expect(preview).toContainText("Alpha beta gamma");
  await expect.poll(savedBody).toBe("Alpha beta gamma");
  await page.keyboard.press("Control+z");
  await expect(preview).toContainText("Alpha beta new gamma");
  await page.keyboard.press("Control+z");
  await expect(preview).toContainText("Alpha beta gamma");
  await page.keyboard.press("Control+y");
  await expect(preview).toContainText("Alpha beta new gamma");
  await expect.poll(savedBody).toBe("Alpha beta new gamma");
  await expect(page.getByTestId("document-save")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(marker).toHaveCount(0);
});

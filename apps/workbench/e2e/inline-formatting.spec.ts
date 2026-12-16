import { expect, test, type APIRequestContext, type Page } from "./fixtures/test";

import { openActivityPanel, selectActivity } from "./support/activity";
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
});

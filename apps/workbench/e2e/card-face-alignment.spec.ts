import {
  expect,
  test,
  type Locator,
} from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

interface TextLine {
  left: number;
  top: number;
  align: string;
}

function firstTextLine(scope: Locator): Promise<TextLine> {
  return scope
    .locator('[data-segment-kind="text"]')
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        align: getComputedStyle(element).textAlign,
      };
    });
}

function expectSameOrigin(a: TextLine, b: TextLine) {
  expect(Math.abs(a.left - b.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.top - b.top)).toBeLessThanOrEqual(1);
  expect(a.align).toBe("left");
}

test("a no-CSS card starts left aligned with one first-line origin", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const frontText = `Alignment front ${Date.now()}`;
  await notes.getByRole("textbox", { name: /front/i }).fill(frontText);
  await notes.getByRole("textbox", { name: /back/i }).fill("Alignment back");

  // Template editor preview for the stock Basic type (no CSS).
  await notes.getByRole("button", { name: "Card type options" }).click();
  const dialog = page.getByRole("dialog", { name: "Card types for Basic" });
  const preview = dialog.getByRole("region", { name: "Preview" });
  const previewTabs = dialog.getByRole("tablist", { name: "Preview" });
  const templateFront = await firstTextLine(preview);
  await previewTabs.getByRole("tab", { name: "Back" }).click();
  const templateBack = await firstTextLine(preview);
  expectSameOrigin(templateFront, templateBack);

  // The note type's scoped CSS still overrides the default.
  const templateTabs = dialog.getByRole("tablist", { name: "Template editor" });
  await templateTabs.getByRole("tab", { name: "Styling" }).click();
  const css = dialog.getByLabel("Template CSS");
  await css.fill(".card { text-align: center; }");
  await expect
    .poll(async () => (await firstTextLine(preview)).align)
    .toBe("center");
  await css.fill("");
  await dialog
    .getByRole("button", { name: "Close card types dialog" })
    .click();

  // Inline Note preview: the Front and Back first lines share the card origin.
  const notePreview = notes.getByRole("complementary", {
    name: "Note preview",
  });
  await notePreview.getByRole("tab", { name: "Front" }).click();
  const noteFront = await firstTextLine(notePreview);
  await notePreview.getByRole("tab", { name: "Back" }).click();
  const noteBack = await firstTextLine(notePreview);
  expectSameOrigin(noteFront, noteBack);
});

test("Review keeps the question and answer first line together", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckName = `Alignment deck ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Alignment review ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  const question = await firstTextLine(review);
  await review.getByRole("button", { name: "Show answer" }).click();
  const answer = await firstTextLine(review);
  expectSameOrigin(question, answer);
});

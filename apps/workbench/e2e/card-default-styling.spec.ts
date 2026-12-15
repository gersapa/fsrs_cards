import { expect, test, type Locator, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

async function openBasicCardsDialog(page: Page) {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes
    .getByRole("textbox", { name: /front/i })
    .fill("Default styling front");
  await notes
    .getByRole("textbox", { name: /back/i })
    .fill("Default styling back");
  await notes.getByRole("button", { name: "Card type options" }).click();
  const dialog = page.getByRole("dialog", { name: "Card types for Basic" });
  const tabs = dialog.getByRole("tablist", { name: "Template editor" });
  await tabs.getByRole("tab", { name: "Styling" }).click();
  return { notes, dialog };
}

async function chooseNoteType(notes: Locator, name: string) {
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: new RegExp(`^${name}`) }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
}

test("the Styling tab exposes the app default and Customize fills an empty field", async ({
  page,
}) => {
  const { dialog } = await openBasicCardsDialog(page);
  const css = dialog.getByLabel("Template CSS");
  await expect(css).toHaveValue("");

  // The default is available read-only, collapsed until opened.
  await dialog.getByText("App default CSS (read-only)").click();
  const defaultCss = dialog.getByLabel("App default CSS");
  await expect(defaultCss).toBeVisible();
  await expect(defaultCss).toHaveValue(/:where\(\.fsrs-md\)/);

  await dialog
    .getByRole("button", { name: "Customize default styles" })
    .click();
  await expect(css).toHaveValue(/:where\(\.fsrs-md\)/);
  await expect(css).toHaveValue(/:where\(\.fsrs-choice\)/);
});

test("Customize and Reset confirm before replacing authored CSS", async ({
  page,
}) => {
  const { dialog } = await openBasicCardsDialog(page);
  const css = dialog.getByLabel("Template CSS");
  await css.fill(".card { color: red; }");

  await dialog
    .getByRole("button", { name: "Replace with default styles" })
    .click();
  await expect(page.getByTestId("css-customize-dialog")).toBeVisible();
  await page.getByTestId("css-customize-cancel").click();
  await expect(css).toHaveValue(".card { color: red; }");

  await dialog
    .getByRole("button", { name: "Replace with default styles" })
    .click();
  await page.getByTestId("css-customize-confirm").click();
  await expect(css).toHaveValue(/:where\(\.fsrs-md\)/);

  await dialog.getByRole("button", { name: "Reset CSS" }).click();
  await page.getByTestId("css-reset-confirm").click();
  await expect(css).toHaveValue("");
});

test("a bare element rule in the template CSS still beats the default", async ({
  page,
}) => {
  const { dialog } = await openBasicCardsDialog(page);
  await dialog.getByLabel("Template CSS").fill("p { font-size: 23px; }");

  const preview = dialog.getByRole("region", { name: "Preview" });
  const paragraph = preview.locator('[data-segment-kind="text"] p').first();
  await expect
    .poll(() =>
      paragraph.evaluate((element) => getComputedStyle(element).fontSize),
    )
    .toBe("23px");
});

test("Image Occlusion exposes the occlusion default in the Styling tab", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await chooseNoteType(notes, "Image Occlusion");
  await notes.getByRole("button", { name: "Card type options" }).click();

  const dialog = page.getByRole("dialog", {
    name: "Card types for Image Occlusion",
  });
  const tabs = dialog.getByRole("tablist", { name: "Template editor" });
  await tabs.getByRole("tab", { name: "Styling" }).click();
  await dialog.getByText("App default CSS (read-only)").click();
  await expect(dialog.getByLabel("App default CSS")).toHaveValue(
    /:where\(\.fsrs-occlusion\)/,
  );
});

test("Review keeps the default paragraph rhythm", async ({ page, request }) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Default style deck ${suffix}`);
  const front = `Default style review ${suffix}`;
  await createCard(request, deckId, `${front}\n\nSecond paragraph`);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  const paragraph = review.locator('[data-segment-kind="text"] p').first();
  await expect
    .poll(() =>
      paragraph.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          marginBottom: style.marginBottom,
          lineHeight: style.lineHeight,
        };
      }),
    )
    .toEqual({ marginBottom: "16.25px", lineHeight: "20.8px" });
});

test("a basic card sizes front and back alike and note fields at 0.9x", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Note size deck ${suffix}`);
  const front = `Note size front ${suffix}`;
  const back = `Note size back ${suffix}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic_user_ai_note",
      deck_id: deckId,
      fields: {
        front,
        back,
        "User Note": "User note body",
        "AI Note": "AI note body",
      },
    },
  });
  expect(created.ok()).toBeTruthy();
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  const computedSize = (locator: Locator) =>
    locator.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );

  const frontText = review
    .locator('[data-card-side="front"] p')
    .filter({ hasText: front })
    .first();
  const baseSize = await computedSize(frontText);

  await review.getByRole("button", { name: "Show answer" }).click();
  const backText = review
    .locator('[data-card-side="back"] p')
    .filter({ hasText: back })
    .first();
  await expect(backText).toBeVisible();
  expect(await computedSize(backText)).toBeCloseTo(baseSize, 1);

  const userBody = review.locator(
    '[data-note-role="user"] .fsrs-note-body',
  );
  const aiBody = review.locator('[data-note-role="ai"] .fsrs-note-body');
  await expect(userBody).toContainText("User note body");
  await expect(aiBody).toContainText("AI note body");
  expect(await computedSize(userBody)).toBeCloseTo(baseSize * 0.9, 1);
  expect(await computedSize(aiBody)).toBeCloseTo(baseSize * 0.9, 1);
});

test("a Uworld Qbank card keeps its own CSS over the default", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Uworld default deck ${suffix}`);
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "uworld_qbank",
      deck_id: deckId,
      fields: {
        front: "Uworld default stem",
        choice_1: "Choice one",
        choice_2: "Choice two",
        choice_3: "Choice three",
        correct: "b",
        source: "UWorld",
        question_id: "12345",
      },
    },
  });
  expect(created.ok()).toBeTruthy();
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText("Uworld default stem")).toBeVisible();

  // Uworld's own choice CSS is applied after the default and wins.
  const choice = review.locator("[data-choice-letter]").first();
  await expect
    .poll(() => choice.evaluate((element) => getComputedStyle(element).padding))
    .toBe("8px 10px");
  const list = review.locator("ul.fsrs-choices").first();
  await expect
    .poll(() => list.evaluate((element) => getComputedStyle(element).gap))
    .toBe("6px");
});


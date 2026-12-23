import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { createCard, createDeck } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


test("the Browser editor follows the user's account setting", async ({
  page,
  request,
}) => {
  await setBrowserEditorOpen(request, false);
  try {
    await page.goto("/");
    await openActivityPanel(page, "Browse", "Browse");
    const browse = page.getByTestId("browse-panel");
    await expect(browse).toBeVisible();
    // Closed by default: the Browser opens without the embedded editor.
    await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);

    // Turn the preference on from Settings.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const section = page.getByTestId("browser-editor-settings");
    await expect(section).toBeVisible();
    const checkbox = section.getByTestId("browser-editor-open");
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await expect(checkbox).toBeChecked();

    // A fresh Browser opens with the editor.
    await page.reload();
    await openActivityPanel(page, "Browse", "Browse");
    const reopened = page.getByTestId("browse-panel");
    await expect(reopened.getByTestId("browser-edit-card")).toBeVisible();

    // The pane's own toggle records the choice for the account too.
    await reopened
      .getByRole("button", { name: "Hide card editor", exact: true })
      .click();
    await expect(reopened.getByTestId("browser-edit-card")).toHaveCount(0);
    await expect
      .poll(async () => {
        const settings = (await (
          await request.get(`/v1/settings`)
        ).json()) as { browser: { editor_open: boolean } };
        return settings.browser.editor_open;
      })
      .toBe(false);

    await page.reload();
    await openActivityPanel(page, "Browse", "Browse");
    await expect(
      page.getByTestId("browse-panel").getByTestId("browser-edit-card"),
    ).toHaveCount(0);
  } finally {
    await setBrowserEditorOpen(request, false);
  }
});

test("the embedded Browser editor keeps Ctrl+S and Ctrl+W after clicking its preview", async ({
  page,
  request,
}) => {
  await setBrowserEditorOpen(request, true);
  try {
    const stamp = Date.now();
    const deckId = await createDeck(request, `Preview focus deck ${stamp}`);
    const front = `Preview focus card ${stamp}`;
    await createCard(request, deckId, front);

    await page.goto("/");
    await openActivityPanel(page, "Browse", "Browse");
    const browse = page.getByTestId("browse-panel");
    const editor = browse.getByTestId("browser-edit-card");
    await expect(editor).toBeVisible();
    await browse.locator("tbody tr", { hasText: front }).click();
    const back = editor.getByRole("textbox", { name: /back/i });
    await expectFieldValue(back, "History answer");
    await back.fill(`Edited preview answer ${stamp}`);

    // Non-focusable preview text drops focus out of the editor fields.
    const preview = editor.getByRole("complementary", { name: "Note preview" });
    await preview.getByText(front).click();
    await page.keyboard.press("Control+s");
    await page.keyboard.press("Control+w");
    // A failed save would leave the draft dirty and open the discard prompt.
    await expect(
      page.getByRole("dialog", { name: "Close without saving" }),
    ).toHaveCount(0);
    await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  } finally {
    await setBrowserEditorOpen(request, false);
  }
});

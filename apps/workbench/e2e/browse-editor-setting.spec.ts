import { expect, test } from "@playwright/test";

import { openActivityPanel } from "./support/activity";
import { setBrowserEditorOpen } from "./support/settings";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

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
          await request.get(`${API}/v1/settings`)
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

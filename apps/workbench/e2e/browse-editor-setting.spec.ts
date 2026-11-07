import { expect, test, type APIRequestContext } from "@playwright/test";

import { openActivityPanel } from "./support/activity";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

async function setEditorOpen(
  request: APIRequestContext,
  editorOpen: boolean,
): Promise<void> {
  const settings = (await (await request.get(`${API}/v1/settings`)).json()) as {
    version: number;
  };
  const response = await request.patch(`${API}/v1/settings`, {
    data: {
      version: settings.version,
      browser: { editor_open: editorOpen },
    },
  });
  expect(response.ok()).toBeTruthy();
}

test("the Browser editor follows the user's account setting", async ({
  page,
  request,
}) => {
  await setEditorOpen(request, false);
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
    await setEditorOpen(request, false);
  }
});

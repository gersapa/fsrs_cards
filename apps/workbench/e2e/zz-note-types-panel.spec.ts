import { expect, test } from "@playwright/test";

import { openActivityPanel } from "./support/activity";

test("the note types activity edits fields, templates, and options", async ({ page }) => {
  const suffix = Date.now();
  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: /Multiple Choice/ }).click();
  await expect(panel.getByRole("heading", { name: "Multiple Choice", exact: true })).toBeVisible();

  await panel.getByRole("tab", { name: "Options" }).click();
  await panel.getByLabel("LaTeX header").fill("\begin{document}");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Saved “Multiple Choice”/)).toBeVisible();

  await panel.getByRole("tab", { name: "Fields" }).click();
  await expect(panel.getByRole("list", { name: "Fields" })).toBeVisible();
  await panel.getByRole("tab", { name: "Templates" }).click();
  await expect(panel.getByRole("combobox", { name: "Template" })).toBeVisible();
  await expect(
    panel.getByRole("textbox", { name: "Front template" }),
  ).toHaveValue("{{front}}\n{{choices}}");

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "New…" }).click();
  const prompt = panel.getByRole("dialog", { name: "New note type" });
  await prompt.getByRole("textbox", { name: "Note type name" }).fill(`Panel ${suffix}`);
  await prompt.getByRole("button", { name: "Add", exact: true }).click();
  await expect(panel.getByRole("button", { name: new RegExp(`Panel ${suffix}`) })).toBeVisible();

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Rename…" }).click();
  const rename = panel.getByRole("dialog", { name: "Rename note type" });
  await rename.getByRole("textbox", { name: "Note type name" }).fill(`Panel renamed ${suffix}`);
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: new RegExp(`Panel renamed ${suffix}`) }),
  ).toBeVisible();

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await panel.getByRole("menuitem", { name: "Confirm delete" }).click();
  await expect(
    panel.getByRole("button", { name: new RegExp(`Panel renamed ${suffix}`) }),
  ).toHaveCount(0);
});

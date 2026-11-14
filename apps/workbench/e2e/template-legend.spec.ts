import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("the template toolbar legend lists every token", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await panel.getByRole("button", { name: /^Multiple Choice\b/ }).first().click();
  await panel.getByRole("tab", { name: "Templates" }).click();

  const help = panel.getByRole("button", { name: "Template field legend" });
  await expect(help).toBeVisible();
  await help.click();
  const legend = panel.getByRole("tooltip");
  await expect(legend).toBeVisible();
  await expect(legend).toContainText("FrontSide");
  await expect(legend).toContainText("CardFlag");
  await expect(legend).toContainText("furigana");
  await expect(legend).toContainText("type:ci");
  await expect(legend).toContainText("TTS");

  // Clicking outside closes it; the panel itself stays open.
  await panel.getByRole("heading", { name: "Note types", exact: true }).click();
  await expect(legend).toHaveCount(0);

  // The mark stays beside the three template tabs, including Styling.
  const templateTabs = panel.getByRole("tablist", {
    name: "Template editor",
  });
  await templateTabs.getByRole("tab", { name: "Back" }).click();
  await expect(help).toBeVisible();
  await templateTabs.getByRole("tab", { name: "Styling" }).click();
  await expect(help).toBeVisible();
  await help.click();
  await expect(legend).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(legend).toHaveCount(0);
});

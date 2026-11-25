import { expect, type Locator, type Page } from "@playwright/test";

import { selectActivity } from "./activity";

/** Open the Default deck's Options panel from the Decks sidebar. */
export async function openDeckOptions(page: Page): Promise<Locator> {
  await page.goto("/");
  await selectActivity(page, "Decks");
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(
    sidebar.getByTestId("deck-table-header").getByText("New", { exact: true }),
  ).toBeVisible();
  const defaultRow = sidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: "Default", exact: true }),
  });
  await expect(defaultRow).toBeVisible();
  await defaultRow.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Actions for Default" });
  await menu.getByRole("menuitem", { name: "Options" }).click();
  const options = page.getByTestId("deck-options-panel");
  await expect(options).toBeVisible();
  return options;
}

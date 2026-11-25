import { expect, test } from "./fixtures/test";
import { selectActivity } from "./support/activity";

async function openDeckOptions(page: import("@playwright/test").Page) {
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

// The library is shared across Playwright specs, so leave the deck and today
// overrides clear even when an assertion fails.
test.afterEach(async ({ request }) => {
  const response = await request.get("/v1/decks");
  if (!response.ok()) {
    return;
  }
  const decks = (await response.json()) as { deck_id: string; name: string }[];
  const defaultDeck = decks.find((deck) => deck.name === "Default");
  if (!defaultDeck) {
    return;
  }
  await request.patch(`/v1/decks/${defaultDeck.deck_id}`, {
    data: { new_per_day: null, reviews_per_day: null },
  });
  await request.delete(`/v1/decks/${defaultDeck.deck_id}/daily-limits/today`);
});

test("deck and today-only daily limits save independently", async ({ page }) => {
  const options = await openDeckOptions(page);

  await options.getByRole("tab", { name: "This deck" }).click();
  const deckNew = options.getByLabel("New cards/day");
  await expect(deckNew).toHaveValue("");
  await deckNew.fill("5");
  await options.getByRole("button", { name: "Save deck settings" }).click();
  await expect(options.getByText("Saved deck settings.")).toBeVisible();
  await expect(deckNew).toHaveValue("5");

  await page.reload();
  const reloaded = await openDeckOptions(page);
  await reloaded.getByRole("tab", { name: "This deck" }).click();
  await expect(reloaded.getByLabel("New cards/day")).toHaveValue("5");

  // Clearing the override returns the field to its inherited placeholder.
  await reloaded.getByLabel("New cards/day").fill("");
  await reloaded.getByRole("button", { name: "Save deck settings" }).click();
  await expect(reloaded.getByText("Saved deck settings.")).toBeVisible();
  await reloaded.getByRole("tab", { name: "Preset" }).click();
  const presetNew = await reloaded
    .getByLabel("New cards/day")
    .inputValue();
  await reloaded.getByRole("tab", { name: "This deck" }).click();
  await expect(reloaded.getByLabel("New cards/day")).toHaveAttribute(
    "placeholder",
    presetNew,
  );

  await reloaded.getByRole("tab", { name: "Today only" }).click();
  const todayNew = reloaded.getByLabel("New cards/day");
  await expect(todayNew).toHaveValue("");
  await todayNew.fill("1");
  await reloaded
    .getByRole("button", { name: "Save today's limits" })
    .click();
  await expect(reloaded.getByText("Saved today's limits.")).toBeVisible();
  await expect(todayNew).toHaveValue("1");

  await page.reload();
  const reopened = await openDeckOptions(page);
  await reopened.getByRole("tab", { name: "Today only" }).click();
  await expect(reopened.getByLabel("New cards/day")).toHaveValue("1");
});

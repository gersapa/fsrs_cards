import { expect, test } from "./fixtures/test";

import { openDeckOptions } from "./support/deckOptions";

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
    data: { retention_override: null },
  });
});

test("retention uses Preset and This deck tabs", async ({ page }) => {
  const options = await openDeckOptions(page);
  const retentionTabs = options.getByRole("tablist", {
    name: "Retention scope",
  });
  await expect(retentionTabs).toBeVisible();
  await expect(
    retentionTabs.getByRole("tab", { name: "Preset" }),
  ).toHaveAttribute("aria-selected", "true");

  const presetInput = options.getByLabel("Desired retention");
  await expect(presetInput).toBeVisible();
  const presetRetention = await presetInput.inputValue();
  expect(presetRetention).not.toBe("");

  await retentionTabs.getByRole("tab", { name: "This deck" }).click();
  const deckInput = options.getByLabel("Desired retention");
  await expect(deckInput).toHaveValue("");
  await expect(deckInput).toHaveAttribute("placeholder", presetRetention);
  await deckInput.fill("82");
  await expect(deckInput).toHaveValue("82");

  // Switching scopes preserves unsaved values.
  await retentionTabs.getByRole("tab", { name: "Preset" }).click();
  await expect(options.getByLabel("Desired retention")).toHaveValue(
    presetRetention,
  );
  await retentionTabs.getByRole("tab", { name: "This deck" }).click();
  await expect(options.getByLabel("Desired retention")).toHaveValue("82");

  // The deck override is saved by the Daily Limits deck save.
  const dailyLimits = options.getByRole("tablist", {
    name: "Daily limit scope",
  });
  await dailyLimits.getByRole("tab", { name: "This deck" }).click();
  await options.getByRole("button", { name: "Save deck settings" }).click();
  await expect(options.getByText("Saved deck settings.")).toBeVisible();

  await page.reload();
  const reloaded = await openDeckOptions(page);
  const reloadedTabs = reloaded.getByRole("tablist", {
    name: "Retention scope",
  });
  await reloadedTabs.getByRole("tab", { name: "This deck" }).click();
  await expect(reloaded.getByLabel("Desired retention")).toHaveValue("82");

  // Clearing the override returns to the inherited preset value.
  await reloaded.getByLabel("Desired retention").fill("");
  const reloadedLimits = reloaded.getByRole("tablist", {
    name: "Daily limit scope",
  });
  await reloadedLimits.getByRole("tab", { name: "This deck" }).click();
  await reloaded
    .getByRole("button", { name: "Save deck settings" })
    .click();
  await expect(reloaded.getByText("Saved deck settings.")).toBeVisible();

  await page.reload();
  const cleared = await openDeckOptions(page);
  await cleared
    .getByRole("tablist", { name: "Retention scope" })
    .getByRole("tab", { name: "This deck" })
    .click();
  const clearedInput = cleared.getByLabel("Desired retention");
  await expect(clearedInput).toHaveValue("");
  await expect(clearedInput).toHaveAttribute("placeholder", presetRetention);

  // Preset-level FSRS controls stay visible in the deck scope.
  await expect(cleared.getByText("FSRS parameters")).toBeVisible();
  await expect(
    cleared.getByRole("button", { name: "Optimize Current Preset" }),
  ).toBeVisible();
  await expect(
    cleared.getByRole("button", { name: "Optimize All Presets" }),
  ).toBeVisible();
  await expect(
    cleared.getByText(/Reschedule cards on change/),
  ).toBeVisible();
});

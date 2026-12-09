import { expect, test } from "./fixtures/test";

import { createCard, createDeck, endAllSessions } from "./support/sessions";

test("running a command with Enter does not reopen the palette", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  const trigger = page.getByRole("button", { name: /Commands/ });
  await trigger.click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();

  const input = palette.getByPlaceholder("Type a command…");
  await input.fill("Open Settings panel");
  await input.press("Enter");

  await expect(palette).toBeHidden();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  // The focus trap restores focus to the Commands trigger; a late Enter must
  // not activate it and mount a second, empty palette over the new panel.
  await page.waitForTimeout(500);
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toHaveCount(0);
});

test("Start or resume review runs from the palette", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckId = await createDeck(request, `Palette start ${suffix}`);
  const front = `Palette start card ${suffix}`;
  await createCard(request, deckId, front);
  await endAllSessions(request);

  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByPlaceholder("Type a command…");
  await input.fill("Start or resume review");
  await input.press("Enter");

  await expect(page.getByTestId("review-panel").getByText(front)).toBeVisible();
});

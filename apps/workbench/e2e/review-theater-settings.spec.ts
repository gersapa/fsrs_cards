import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("review theater preferences size and dim the window", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("review-theater-settings");
  await expect(settings).toBeVisible();
  const maxWidth = settings.getByTestId("review-theater-max-width");
  const transparency = settings.getByTestId("review-theater-transparency");
  await maxWidth.focus();
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(maxWidth).toHaveValue("40");
  await transparency.focus();
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(transparency).toHaveValue("10");

  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(
    review.getByRole("button", { name: "Show answer" }),
  ).toBeVisible();
  await review.getByTestId("review-theater-mode").click();
  const theater = page.getByTestId("review-theater-window");
  await expect(theater).toBeVisible();
  const viewport = page.viewportSize()!;
  const box = await theater.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeCloseTo(viewport.width * 0.4, -1);
  expect(
    await page.evaluate(() => {
      const element = document.querySelector(
        '[data-testid="review-theater-scrim"]',
      );
      return element ? getComputedStyle(element).backgroundColor : null;
    }),
  ).toBe("rgba(0, 0, 0, 0.9)");

  await page.keyboard.press("Control+k");
  const paletteInput = page.getByPlaceholder("Type a command…");
  await paletteInput.fill("Review: Exit focus/theater");
  await page.keyboard.press("Enter");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const resetSettings = page.getByTestId("review-theater-settings");
  await resetSettings.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(resetSettings.getByTestId("review-theater-max-width")).toHaveValue(
    "60",
  );
  await expect(
    resetSettings.getByTestId("review-theater-transparency"),
  ).toHaveValue("30");
});

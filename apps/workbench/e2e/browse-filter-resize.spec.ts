import { expect, test } from "@playwright/test";

import { openActivityPanel } from "./support/activity";

async function openBrowse(page: import("@playwright/test").Page) {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  await expect(page.getByTestId("browse-panel")).toBeVisible();
}

test("the Browse filter pane resizes by drag and remembers its width", async ({
  page,
}) => {
  await openBrowse(page);
  const filters = page.getByRole("complementary", { name: "Browse filters" });
  const handle = page.getByTestId("browse-filter-resizer");
  await expect(filters).toBeVisible();
  await expect(handle).toBeVisible();

  const before = (await filters.boundingBox())!;
  const stripe = (await handle.boundingBox())!;
  const y = before.y + before.height / 2;
  const x = stripe.x + 3;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(async () => (await filters.boundingBox())?.width ?? 0)
    .toBeGreaterThan(before.width + 40);
  const dragged = (await filters.boundingBox())!;
  await expect(handle).toHaveAttribute(
    "aria-valuenow",
    String(Math.round(dragged.width)),
  );

  // The width is a per-profile preference, so it survives a reload.
  await page.reload();
  await openActivityPanel(page, "Browse", "Browse");
  const reloaded = page.getByRole("complementary", { name: "Browse filters" });
  await expect
    .poll(async () => (await reloaded.boundingBox())?.width ?? 0)
    .toBeGreaterThan(before.width + 40);

  // The separator is keyboard-adjustable without changing the visual style.
  const keyboardHandle = page.getByTestId("browse-filter-resizer");
  const keyboardBefore = (await reloaded.boundingBox())!.width;
  await keyboardHandle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect
    .poll(async () => (await reloaded.boundingBox())?.width ?? 0)
    .toBeLessThan(keyboardBefore - 4);
});

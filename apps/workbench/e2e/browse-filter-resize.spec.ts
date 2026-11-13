import {
  expect,
  test,
  type Locator,
  type Page,
} from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

async function openBrowse(page: Page) {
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

  // A raw mouse drag can miss under load; retry against the current geometry.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stripe = (await handle.boundingBox())!;
    const box = (await filters.boundingBox())!;
    const y = box.y + box.height / 2;
    // Grab the middle of the separator, not its edge (which can be a collapse
    // affordance), so the drag cannot hide the pane it is resizing.
    const x = stripe.x + stripe.width / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 6 });
    await page.mouse.up();
    try {
      await expect
        .poll(async () => (await filters.boundingBox())?.width ?? 0, {
          timeout: 3_000,
        })
        .toBeGreaterThan(before.width + 40);
      break;
    } catch (error) {
      if (attempt === 2) {
        throw error;
      }
    }
  }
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

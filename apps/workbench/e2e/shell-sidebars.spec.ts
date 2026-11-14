import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { raiseDailyLimits } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


// The Browser editor open flag is a shared account setting; a previous spec may
// have left the pane open, which hides the Browse selection bar.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

// Specs share one temporary library and session state; a previous spec can
// leave an active set behind, which makes Study Now refuse silently.
async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
  if (active?.session?.status === "active") {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

test("the header toggles both sidebars and the secondary sidebar resizes", async ({
  page,
}) => {
  await page.goto("/");
  const primary = page.getByTestId("contextual-sidebar");
  const secondary = page.getByTestId("secondary-sidebar");
  const primaryToggle = page.getByRole("button", {
    name: "Toggle primary sidebar",
  });
  const secondaryToggle = page.getByRole("button", {
    name: "Toggle secondary sidebar",
  });

  await expect(primary).toBeVisible();
  await expect(secondary).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Notifications (coming soon)" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Help (coming soon)" }),
  ).toBeDisabled();

  await expect(primaryToggle).toHaveAttribute("aria-pressed", "true");
  await primaryToggle.click();
  await expect(primary).toBeHidden();
  await expect(primaryToggle).toHaveAttribute("aria-pressed", "false");
  await primaryToggle.click();
  await expect(primary).toBeVisible();

  await secondaryToggle.click();
  await expect(secondary).toBeVisible();
  await expect(
    secondary.getByRole("button", { name: "Chat history" }),
  ).toBeVisible();

  const before = await secondary.boundingBox();
  const resizer = page.getByTestId("secondary-sidebar-resizer");
  const handle = await resizer.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();

  const startX = handle!.x + handle!.width / 2;
  const startY = handle!.y + handle!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 60, startY, { steps: 5 });
  await page.mouse.up();

  const after = await secondary.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 30);

  await page.reload();
  const reloaded = page.getByTestId("secondary-sidebar");
  await expect(reloaded).toBeVisible();
  const reloadedBox = await reloaded.boundingBox();
  expect(reloadedBox!.width).toBeGreaterThan(before!.width + 30);
});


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

test("the fixed sidebar Notes shortcut opens the notes pane", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
});

test("the Notes shortcut raises a detached editor", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  await expect(popup.getByTestId("notes-panel")).toBeVisible();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // The field history listener lives on the editor element, so it follows the
  // pane into the popout window.
  const front = popup
    .getByTestId("notes-panel")
    .getByRole("textbox", { name: /front/i });
  await front.fill("detached undo");
  await front.click();
  await popup.keyboard.press("Control+z");
  await expectFieldValue(front, "");

  await page.getByTestId("notes-shortcut").click();
  await expect.poll(() => popup.evaluate(() => document.hasFocus())).toBe(true);
});

test("the detached Notes pane opens the Preview in its own window", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  const notes = popup.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = popup.getByTestId("preview-window");
  await expect(preview).toBeVisible();
  const viewport = await popup.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
  }));
  const box = (await preview.boundingBox())!;
  expect(Math.abs(box.width - viewport.width * 0.8)).toBeLessThanOrEqual(2);
  expect(Math.abs(box.height - viewport.height * 0.8)).toBeLessThanOrEqual(2);

  await popup.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(notes).toBeVisible();
});

test("the Notes shortcut reopens an editor after its detached window closes", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  await expect(popup.getByTestId("notes-panel")).toBeVisible();

  await popup.close();
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel").first()).toBeVisible();
});

test("the Overview Add targets a detached editor", async ({ page }) => {
  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  await expect(page.getByTestId("overview-panel")).toBeVisible();

  // Split so the Overview stays in the grid while Notes lives in the new pane.
  await page.getByRole("button", { name: "Split vertically" }).click();
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(popup.getByTestId("notes-panel")).toBeVisible();

  await page.getByTestId("overview-add").click();
  await expect.poll(() => popup.evaluate(() => document.hasFocus())).toBe(true);
  await expect(
    popup.getByTestId("notes-panel").getByLabel("Note deck"),
  ).toBeVisible();
});


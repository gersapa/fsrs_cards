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

test("panes replace each other, split, and reset without tabs", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);

  // Opening a panel replaces the central pane; no tab strip appears.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.getByTestId("welcome-panel")).toHaveCount(0);
  await expect(page.locator(".dv-tab:visible")).toHaveCount(0);

  await page.waitForFunction(() => {
    const raw = window.localStorage.getItem("fsrs-cards.workspace.layout.v1");
    if (!raw) {
      return false;
    }
    try {
      const parsed = JSON.parse(raw) as { panels?: unknown[] };
      return Array.isArray(parsed.panels) && parsed.panels.length === 1;
    } catch {
      return false;
    }
  });
  await page.reload();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.locator(".dv-tab:visible")).toHaveCount(0);

  // The dock controls split the area and each group keeps one pane.
  await page.getByRole("button", { name: "Split vertically" }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(2);
  await page.getByRole("button", { name: "Split horizontally" }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(3);

  await openActivityPanel(page, "Statistics", "Statistics");
  await expect(page.getByTestId("statistics-panel")).toHaveCount(1);
  await expect(page.getByTestId("notes-panel")).toHaveCount(2);

  await page.getByRole("button", { name: "Close pane" }).click();
  await expect(page.getByTestId("statistics-panel")).toHaveCount(0);

  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("button", { name: /Reset layout/ }).click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // Reset layout is also an icon pinned to the bottom of the fixed activity bar.
  await page.getByRole("button", { name: "Split vertically" }).click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(2);
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Reset layout" })
    .click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
});

test("the header breadcrumb arrows walk pane history", async ({ page }) => {
  await page.goto("/");
  const back = page.getByRole("button", { name: "Previous pane" });
  const forward = page.getByRole("button", { name: "Next pane" });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();

  // Opening Notes replaces Welcome; Back restores the pane it replaced.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.getByTestId("welcome-panel")).toHaveCount(0);
  await expect(back).toBeEnabled();
  await expect(forward).toBeDisabled();

  await back.click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(forward).toBeEnabled();

  await forward.click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.getByTestId("welcome-panel")).toHaveCount(0);
});

test("the editor closes to the previous pane and warns about unsaved work", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  // An untouched editor closes without a warning.
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // Typing marks the note dirty, so Close asks before discarding.
  await page.getByTestId("notes-shortcut").click();
  const reopened = page.getByTestId("notes-panel");
  await reopened.getByRole("textbox", { name: /front/i }).fill("unsaved front");
  await reopened.getByRole("button", { name: "Close", exact: true }).click();
  const warning = page.getByRole("dialog", { name: "Close without saving" });
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Keep editing" }).click();
  await expect(warning).toHaveCount(0);
  await expect(reopened).toBeVisible();

  await reopened.getByRole("button", { name: "Close", exact: true }).click();
  await warning.getByRole("button", { name: "Discard and close" }).click();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
});

test("a saved note closes without a warning when the tag only differed in case", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("tag case front");
  await notes.getByRole("textbox", { name: /back/i }).fill("tag case back");
  // The backend stores tags lowercased, so this typed case must not leave the
  // editor looking dirty after a successful save.
  await notes.getByRole("textbox", { name: "Tags" }).fill("Microbiology");
  await notes.getByRole("button", { name: "Save", exact: true }).click();
  // Wait for the create request to finish (edit-only actions appear) so Close
  // runs against the saved note rather than the in-flight draft.
  await expect(notes.getByRole("button", { name: "Delete note" })).toBeVisible();

  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Close without saving" }),
  ).toHaveCount(0);
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
});

test("the activity bar's add button prefills the deck from the current pane", async ({
  page,
  request,
}) => {
  const deckList = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the add-context E2E deck.");
  }
  const deckName = `Add context deck ${Date.now()}`;
  const created = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(created.ok()).toBeTruthy();
  const deck = (await created.json()) as { deck_id: string };

  await page.goto("/");
  const add = page.getByTestId("add-note-shortcut");
  const dialog = page.getByRole("dialog", { name: "Add note" });

  // The activity-bar + always opens Fast Add, never the full editor.
  await add.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Deck")).not.toHaveValue("");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The Decks pane with no deck selected falls back to the Default deck.
  await openOverviewFromDecksMenu(page);
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await add.click();
  await expect(dialog.getByLabel("Deck").locator("option:checked")).toHaveText(
    "Default",
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // Selecting a deck prefills the dialog.
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await add.click();
  await expect(dialog.getByLabel("Deck")).toHaveValue(deck.deck_id);
});

test("a pane detaches into its own window", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Statistics", "Statistics");
  await expect(page.getByTestId("statistics-panel")).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(/popout\.html/);
  await expect(popup.locator("body")).toContainText("Statistics", {
    timeout: 15_000,
  });
});

test("the activity bar switches and collapses the sidebar without changing the pane", async ({
  page,
}) => {
  await page.goto("/");
  const activityBar = page.getByTestId("activity-bar");
  const sidebar = page.getByTestId("contextual-sidebar");
  const welcome = page.getByTestId("welcome-panel");
  const statistics = activityBar.getByRole("button", {
    name: "Statistics",
    exact: true,
  });
  const simulation = activityBar.getByRole("button", { name: "Simulation" });

  await expect(sidebar).toBeVisible();
  await expect(welcome).toBeVisible();

  // A different icon switches the sidebar and leaves Welcome alone.
  await statistics.click();
  await expect(sidebar).toBeVisible();
  await expect(
    sidebar.getByRole("heading", { name: "Statistics", exact: true }),
  ).toBeVisible();
  await expect(welcome).toBeVisible();
  await expect(page.getByTestId("statistics-panel")).toHaveCount(0);
  await expect(activityBar.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(statistics).toHaveAttribute("aria-current", "page");
  await expect(statistics).toHaveAttribute("aria-expanded", "true");

  await simulation.click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("heading", { name: "Simulation" })).toBeVisible();
  await expect(welcome).toBeVisible();
  await expect(activityBar.locator('[aria-current="page"]')).toHaveCount(1);

  // Re-clicking the active icon only collapses; the selection stays current.
  await simulation.click();
  await expect(sidebar).toBeHidden();
  await expect(welcome).toBeVisible();
  await expect(simulation).toHaveAttribute("aria-current", "page");
  await expect(simulation).toHaveAttribute("aria-expanded", "false");
  await expect(activityBar.locator('[aria-current="page"]')).toHaveCount(1);

  // Re-clicking it again only expands; the pane is still untouched.
  await simulation.click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("heading", { name: "Simulation" })).toBeVisible();
  await expect(welcome).toBeVisible();
  await expect(page.getByTestId("simulation-panel")).toHaveCount(0);

  // Only the sidebar's explicit opener changes the middle pane.
  await openPanelFromSidebar(page, "Simulation");
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  await expect(welcome).toHaveCount(0);

  // The Notes shortcut is a pane action, not a second active activity.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await expect(page.getByTestId("notes-shortcut")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("notes-shortcut")).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(activityBar.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(simulation).toHaveAttribute("aria-current", "page");

  // Switching to Statistics keeps the Notes pane and does not open Statistics.
  await statistics.click();
  await expect(
    sidebar.getByRole("heading", { name: "Statistics", exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await expect(page.getByTestId("statistics-panel")).toHaveCount(0);
  await expect(statistics).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("notes-shortcut")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the primary sidebar can be resized and remembers the width", async ({
  page,
}) => {
  await page.goto("/");
  const sidebar = page.getByTestId("contextual-sidebar");
  const resizer = page.getByTestId("sidebar-resizer");
  await expect(sidebar).toBeVisible();
  await expect(resizer).toBeVisible();

  const before = await sidebar.boundingBox();
  const handle = await resizer.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();

  const startX = handle!.x + handle!.width / 2;
  const startY = handle!.y + handle!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 80, startY, { steps: 5 });
  await page.mouse.up();

  const after = await sidebar.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 40);

  await page.reload();
  const reloaded = await page.getByTestId("contextual-sidebar").boundingBox();
  expect(reloaded!.width).toBeGreaterThan(before!.width + 40);
});

test("the command box is centred in the header", async ({ page }) => {
  await page.goto("/");
  const header = page.locator("header").first();
  const command = page.getByRole("button", { name: /Commands/ });
  await expect(command).toBeVisible();
  await expect
    .poll(async () => {
      const buttonBox = await command.boundingBox();
      const headerBox = await header.boundingBox();
      if (!buttonBox || !headerBox) {
        return Number.POSITIVE_INFINITY;
      }
      const buttonCentre = buttonBox.x + buttonBox.width / 2;
      const headerCentre = headerBox.x + headerBox.width / 2;
      return Math.abs(buttonCentre - headerCentre);
    })
    .toBeLessThan(2);
});

test("hovering a deck row marks its first-level deck too", async ({
  page,
  request,
}) => {
  const deckList = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parentName = `Hover parent ${suffix}`;
  const childName = `Hover child ${suffix}`;
  const parent = (await (
    await request.post(`/v1/decks`, {
      data: { name: parentName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };
  const child = (await (
    await request.post(`/v1/decks`, {
      data: { name: childName, preset_id: presetId, parent_id: parent.deck_id },
    })
  ).json()) as { deck_id: string };

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: `Expand ${parentName}` }).click();

  const parentRow = sidebar.locator(`[data-deck-row="${parent.deck_id}"]`);
  const childRow = sidebar.locator(`[data-deck-row="${child.deck_id}"]`);
  const otherRow = sidebar.locator('[data-deck-name="Default"]');
  await expect(childRow).toBeVisible();
  await expect(otherRow).toBeVisible();

  const background = (row: typeof parentRow) =>
    row.evaluate((element) => getComputedStyle(element).backgroundColor);
  const resting = await background(otherRow);

  // Hovering the subdeck marks both it and the first-level deck it belongs to.
  await childRow.hover();
  const marked = await background(childRow);
  expect(marked).not.toBe(resting);
  expect(await background(parentRow)).toBe(marked);

  // Moving to the first-level deck keeps the same dark treatment.
  await parentRow.hover();
  expect(await background(parentRow)).toBe(marked);
  expect(await background(childRow)).toBe(resting);
});


import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue, pasteText } from "./support/fields";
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

test("a basic note can be authored and deleted from the library", async ({ page }) => {
  const front = `Playwright question ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  const notesPanel = page.getByTestId("notes-panel");

  await notesPanel.getByRole("button", { name: "New", exact: true }).first().click();
  await notesPanel.getByLabel("Note deck").selectOption({ label: "Default" });
  await notesPanel.getByRole("textbox", { name: /front/i }).fill(front);
  await notesPanel.getByRole("textbox", { name: /back/i }).fill("Playwright answer");
  const preview = notesPanel.getByRole("complementary", { name: "Note preview" });
  await expect(preview.getByText(front)).toBeVisible();
  await notesPanel.getByRole("button", { name: "Save" }).click();
  await expect(notesPanel.getByLabel("Note type")).toBeEnabled();
  await expect(preview.getByText(front)).toBeVisible();

  await notesPanel.getByRole("button", { name: "Delete note" }).click();
  await notesPanel.getByRole("button", { name: "Confirm delete note" }).click();
  await expect(notesPanel.getByText(front)).toHaveCount(0);
});

test("capture sugar switches a new note to Cloze", async ({ page }) => {
  const front = `Capture sugar ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).first().click();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes
    .getByRole("textbox", { name: /front/i })
    .fill(`${front} is ==red|basic color==`);

  await expect(notes.getByRole("button", { name: "Note type" })).toContainText(
    "Cloze",
  );
  await expectFieldValue(
    notes.getByRole("textbox", { name: /text/i }),
    `${front} is {{c1::red::basic color}}`,
  );
  await expect(notes.getByTestId("capture-notice")).toContainText(
    "Switched to Cloze",
  );

  await notes.getByRole("button", { name: "Save" }).click();
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(preview.getByText("[basic color]")).toBeVisible();
});

test("the note editor splits a pasted question::answer", async ({ page }) => {
  const front = `Editor split ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).first().click();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await pasteText(
    notes.getByRole("textbox", { name: /front/i }),
    `${front}::Editor answer`,
  );

  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
    front,
  );
  await expectFieldValue(
    notes.getByRole("textbox", { name: /back/i }),
    "Editor answer",
  );

  await notes.getByRole("button", { name: "Save" }).click();
  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
    front,
  );
  await expectFieldValue(
    notes.getByRole("textbox", { name: /back/i }),
    "Editor answer",
  );
});

test("creating a note requires an explicit deck", async ({ page }) => {
  const front = `Explicit deck note ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).first().click();
  const create = notes.getByRole("button", { name: "Save" });
  await expect(notes.getByLabel("Note deck")).toHaveValue("");
  await expect(create).toBeEnabled();
  await create.click();
  await expect(notes.getByText("Choose a deck before saving.")).toBeVisible();

  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await expect(create).toBeEnabled();
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("A");
  await create.click();
  await expect(
    notes.getByRole("complementary", { name: "Note preview" }).getByText(front),
  ).toBeVisible();
});

test("a deck row highlights without opening notes and its menu opens deck options", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const header = sidebar.getByTestId("deck-table-header");
  await expect(header.getByText("New", { exact: true })).toBeVisible();
  await expect(header.getByText("Learn", { exact: true })).toBeVisible();
  await expect(header.getByText("Due", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Deck options" }).click();
  const headerMenu = sidebar.getByRole("menu");
  const headerItems = await headerMenu
    .locator('[role="menuitem"], [role="menuitemcheckbox"]')
    .allTextContents();
  expect(headerItems[0]).toContain("Open Overview panel");
  expect(headerItems[1]).toContain("New deck");
  expect(headerItems[2]).toContain("Organize decks");
  await header.dispatchEvent("pointerdown");
  await expect(headerMenu).toHaveCount(0);

  const defaultRow = sidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: "Default", exact: true }),
  });
  await defaultRow.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Actions for Default" });
  for (const item of [
    "Rename",
    "Options",
    "Export",
    "Import",
    "Delete",
    "Reset deck",
  ]) {
    await expect(menu.getByRole("menuitem", { name: item })).toBeVisible();
  }

  await menu.getByRole("menuitem", { name: "Options" }).click();
  const options = page.getByTestId("deck-options-panel");
  await expect(options).toBeVisible();
  await expect(options.getByRole("heading", { name: "Options for Default" })).toBeVisible();
  await expect(options.getByLabel("Preset", { exact: true })).toBeVisible();
  const newPerDay = options.getByLabel("New cards/day");
  await newPerDay.fill("25");
  await options.getByRole("button", { name: "Save preset", exact: true }).click();
  await expect(options.getByText(/Saved/)).toBeVisible();
  await expect(newPerDay).toHaveValue("25");
  await newPerDay.fill("20");
  await options.getByRole("button", { name: "Save preset", exact: true }).click();
  await expect(newPerDay).toHaveValue("20");

  await page.reload();
  const reloadedSidebar = page.getByTestId("contextual-sidebar");
  await reloadedSidebar.getByRole("button", { name: "Default", exact: true }).click();
  const reloadedRow = reloadedSidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: "Default", exact: true }),
  });
  await expect(
    reloadedRow.getByRole("button", { name: "Default", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(page.locator(".dv-tab", { hasText: "Notes" })).toHaveCount(0);
});

test("the rename deck dialog edits the deck name", async ({ page }) => {
  const original = `Rename me ${Date.now()}`;
  const renamed = `${original} renamed`;

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await sidebar.getByRole("menuitem", { name: "New deck" }).click();
  const create = page.getByRole("dialog", { name: "Create Deck" });
  await create.getByLabel("New deck name:").fill(original);
  await create.getByRole("button", { name: "OK" }).click();

  const row = sidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: original, exact: true }),
  });
  await row.click({ button: "right" });
  await page
    .getByRole("menu", { name: `Actions for ${original}` })
    .getByRole("menuitem", { name: "Rename" })
    .click();

  const dialog = page.getByRole("dialog", { name: "Rename Deck" });
  const input = dialog.getByLabel("Deck name:");
  await expect(input).toHaveValue(original);
  await input.fill(renamed);
  await dialog.getByRole("button", { name: "OK" }).click();

  await expect(
    sidebar.getByRole("button", { name: renamed, exact: true }),
  ).toBeVisible();
});

test("the decks header menu creates a deck path", async ({ page }) => {
  const deckName = `Menu deck ${Date.now()}`;

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await sidebar.getByRole("menuitem", { name: "New deck" }).click();

  const dialog = page.getByRole("dialog", { name: "Create Deck" });
  await expect(dialog).toBeVisible();
  const input = dialog.getByLabel("New deck name:");
  await input.fill(deckName);
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(
    sidebar.getByRole("button", { name: deckName, exact: true }),
  ).toBeVisible();

  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  await page.getByRole("button", { name: "Deck options" }).click();
  await sidebar.getByRole("menuitem", { name: "New deck" }).click();
  const subdeckDialog = page.getByRole("dialog", { name: "Create Deck" });
  const subdeckInput = subdeckDialog.getByLabel("New deck name:");
  await expect(subdeckInput).toHaveAttribute("placeholder", `${deckName}::`);
  await subdeckInput.press("Tab");
  await expect(subdeckInput).toHaveValue(`${deckName}::`);
  await subdeckInput.pressSequentially("Child");
  await subdeckDialog.getByRole("button", { name: "OK" }).click();
  await sidebar.getByRole("button", { name: `Expand ${deckName}` }).click();
  await expect(
    sidebar.getByRole("button", { name: "Child", exact: true }),
  ).toBeVisible();
});


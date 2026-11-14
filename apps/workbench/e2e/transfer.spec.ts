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

test("import/export exports JSON and CSV and imports rows", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await panel.getByTestId("export-tab").click();
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(/format_version/);

  await panel.getByRole("button", { name: "Export CSV" }).click();
  await expect(panel.getByLabel("CSV payload")).toHaveValue(/note_guid/);

  await panel.getByTestId("import-tab").click();
  await panel.getByTestId("csv-file-input").setInputFiles({
    name: "rows.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("front,back\nTransfer import question,Answer\n"),
  });
  await expect(panel.getByTestId("import-preview")).toBeVisible();
  const importButton = panel.getByTestId("import-button");
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(panel.getByTestId("import-report")).toContainText("1 added");

  await panel.getByTestId("export-tab").click();
  await panel.getByTestId("export-json-scope").selectOption("search");
  await panel
    .getByTestId("export-json-search")
    .fill("Transfer import question");
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(
    /Transfer import question/,
  );

  await panel.getByTestId("export-csv-format").selectOption("simple");
  await panel.getByRole("button", { name: "Export CSV" }).click();
  await expect(panel.getByLabel("CSV payload")).toHaveValue(/^front\tback/);
  await expect(panel.getByLabel("CSV payload")).not.toHaveValue(/note_guid/);
});

test("deck export opens the Transfer panel at the deck JSON scope", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks", exact: true })
    .click();
  const tree = page.getByRole("region", { name: "Decks" });
  await expect(tree).toBeVisible();
  await tree
    .locator("[data-deck-row]")
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Export", exact: true }).click();

  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("export-tab")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(panel.getByTestId("export-json-scope")).toHaveValue("deck");
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(/"kind": "deck"/);

  await panel.getByTestId("export-json-scope").selectOption("deck_subtrees");
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(
    /"include_subdecks": true/,
  );
});

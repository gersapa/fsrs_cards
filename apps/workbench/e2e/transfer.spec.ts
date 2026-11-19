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

  await panel.getByTestId("export-note-type").selectOption("basic");
  await panel.getByRole("button", { name: "Export CSV" }).click();
  await expect(panel.getByLabel("CSV payload")).toHaveValue(/#separator:/);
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

test("text exports ask for a save location and report where they saved", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const target = window as unknown as {
      showSaveFilePicker?: (options: {
        suggestedName: string;
        types: { description: string; accept: Record<string, string[]> }[];
      }) => Promise<unknown>;
      __pickerOptions?: unknown;
      __savedText?: string;
    };
    target.showSaveFilePicker = async (options) => {
      target.__pickerOptions = options;
      return {
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (text: string) => {
            target.__savedText = text;
          },
          close: async () => undefined,
          abort: async () => undefined,
        }),
      };
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();
  await panel.getByTestId("export-tab").click();

  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByTestId("export-json-notice")).toContainText(
    "folder you chose",
  );
  const jsonOptions = await page.evaluate(
    () =>
      (
        window as unknown as {
          __pickerOptions?: { suggestedName?: string };
        }
      ).__pickerOptions,
  );
  expect(jsonOptions?.suggestedName).toMatch(/\.json$/);
  const jsonText = await page.evaluate(
    () =>
      (window as unknown as { __savedText?: string }).__savedText ?? "",
  );
  expect(jsonText).toContain("format_version");

  await panel.getByTestId("export-note-type").selectOption("basic");
  await panel.getByRole("button", { name: "Export CSV" }).click();
  await expect(panel.getByTestId("export-csv-notice")).toContainText(
    "folder you chose",
  );
  const csvOptions = await page.evaluate(
    () =>
      (
        window as unknown as {
          __pickerOptions?: { suggestedName?: string };
        }
      ).__pickerOptions,
  );
  expect(csvOptions?.suggestedName).toMatch(/\.csv$/);
  const csvText = await page.evaluate(
    () =>
      (window as unknown as { __savedText?: string }).__savedText ?? "",
  );
  expect(csvText).toContain("note_guid");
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

test("the import preview scrolls horizontally and caps field widths", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import / export", exact: true })
    .click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();
  await panel.getByTestId("import-tab").click();

  const headers = [
    "front",
    "a-very-long-column-name-that-needs-truncating",
    "empty",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
  ];
  const longValue = "L".repeat(120);
  const values = [
    longValue,
    "short",
    "",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
  ];
  await panel.getByTestId("csv-file-input").setInputFiles({
    name: "wide.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`${headers.join(",")}\n${values.join(",")}\n`),
  });

  const preview = panel.getByTestId("import-preview");
  await expect(preview).toBeVisible();
  const wrap = panel.getByTestId("import-preview-wrap");
  expect(
    await wrap.evaluate((element) => element.scrollWidth > element.clientWidth),
  ).toBe(true);

  const firstRow = preview.locator("tbody tr").first();
  const longCell = firstRow.locator("td").first().locator("span");
  expect(
    await longCell.evaluate((element) => element.scrollWidth > element.clientWidth),
  ).toBe(true);
  expect(
    await longCell.evaluate(
      (element) => getComputedStyle(element).textOverflow,
    ),
  ).toBe("ellipsis");
  await expect(firstRow.locator("td").first()).toHaveAttribute("title", longValue);

  const emptyCell = firstRow.locator("td").nth(2);
  await expect(emptyCell).toHaveText("—");
  const emptySpan = emptyCell.locator("span");
  expect(
    await emptySpan.evaluate(
      (element) => getComputedStyle(element).minWidth !== "0px",
    ),
  ).toBe(true);
  expect(
    await emptySpan.evaluate(
      (element) => element.getBoundingClientRect().width,
    ),
  ).toBeGreaterThan(0);

  const longHeader = preview.locator("thead th").nth(1).locator("span span").last();
  expect(
    await longHeader.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
});

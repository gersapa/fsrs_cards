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

test("import/export imports rows and exports notes and cards tables", { tag: "@smoke" }, async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as unknown as {
      showSaveFilePicker?: (options: {
        suggestedName: string;
      }) => Promise<unknown>;
      __pickerOptions?: unknown;
      __savedText?: string;
    };
    target.showSaveFilePicker = async (options) => {
      target.__pickerOptions = options;
      return {
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (data: string | BufferSource) => {
            if (typeof data === "string") {
              target.__savedText = data;
            }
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

  await panel.getByTestId("import-file-input").setInputFiles({
    name: "rows.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from("front\tback\nTransfer import question\tAnswer\n"),
  });
  await expect(panel.getByTestId("mapping-preview")).toBeVisible();
  const importButton = panel.getByTestId("import-button");
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(panel.getByTestId("import-report")).toContainText("1 added");

  await panel.getByTestId("transfer-tab-export").click();
  await panel.getByTestId("export-format-notes").click();
  await panel.getByTestId("export-scope-kind").selectOption("search");
  await panel
    .getByTestId("export-search")
    .fill("Transfer import question");
  await expect(panel.getByTestId("export-summary")).toContainText("1 notes");
  await panel.getByTestId("export-button").click();
  await expect(panel.getByTestId("export-result")).toContainText("Exported");
  const notesOptions = await page.evaluate(
    () =>
      (
        window as unknown as {
          __pickerOptions?: { suggestedName?: string };
        }
      ).__pickerOptions,
  );
  expect(notesOptions?.suggestedName).toMatch(/\.tsv$/);
  const notesText = await page.evaluate(
    () =>
      (window as unknown as { __savedText?: string }).__savedText ?? "",
  );
  expect(notesText).toContain("#separator:");
  expect(notesText).toContain("guid");

  await panel.getByTestId("export-format-cards").click();
  await panel.getByTestId("export-button").click();
  await expect(panel.getByTestId("export-result")).toContainText("Exported");
  const cardsText = await page.evaluate(
    () =>
      (window as unknown as { __savedText?: string }).__savedText ?? "",
  );
  expect(cardsText).toContain("Question");
  expect(cardsText).toContain("Answer");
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
  await panel.getByTestId("transfer-tab-export").click();

  await panel.getByTestId("export-format-notes").click();
  await panel.getByTestId("export-scope-kind").selectOption("collection");
  await panel.getByTestId("export-button").click();
  await expect(panel.getByTestId("export-result")).toContainText(
    "folder you chose",
  );
  const notesOptions = await page.evaluate(
    () =>
      (
        window as unknown as {
          __pickerOptions?: { suggestedName?: string };
        }
      ).__pickerOptions,
  );
  expect(notesOptions?.suggestedName).toMatch(/\.tsv$/);
  const notesText = await page.evaluate(
    () =>
      (window as unknown as { __savedText?: string }).__savedText ?? "",
  );
  expect(notesText).toContain("#separator:");
});

test("deck export opens the Transfer panel at the deck archive scope", async ({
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
  await expect(panel.getByTestId("transfer-tab-export")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(panel.getByTestId("export-format-fszd")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(panel.getByTestId("export-scope-kind")).toHaveValue(
    "deck_subtrees",
  );
  await expect(panel.getByTestId("export-deck")).not.toHaveValue("");
});

test("an unknown note type is a row failure, not a stuck import", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await panel.getByTestId("import-file-input").setInputFiles({
    name: "mixed.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(
      "note_type\tfront\tback\nBasic\tValid question\tValid answer\nmissing_type\tBad question\tBad answer\n",
    ),
  });
  await expect(panel.getByTestId("mapping-preview")).toBeVisible();
  await panel.getByTestId("import-button").click();
  await expect(panel.getByTestId("import-report")).toContainText("1 added");
  await expect(panel.getByTestId("import-groups")).toContainText("Failed 1");
  await expect(panel.getByTestId("import-group-failed")).toContainText(
    "missing_type",
  );
  await expect(panel.getByTestId("import-notice")).toHaveCount(0);
});

test("a mixed file maps every positional field of the widest type", async ({
  page,
  request,
}) => {
  const fields = [
    "front",
    "stem_media",
    ...Array.from({ length: 12 }, (_, index) => `choice_${index + 1}`),
    "correct",
    "explanation",
    "explanation_media",
    "source",
    "question_id",
    "user_notes",
    "agent_notes",
  ];
  const noteType = {
    format: "fsrs-cards-note-type",
    format_version: 1,
    note_type: {
      name: "Uworld Qbank",
      schema_version: 1,
      fields: fields.map((name, ordinal) => ({
        name,
        ordinal,
        required: name === "front" || name.startsWith("choice_"),
      })),
      templates: [
        {
          key: "multiple_choice",
          name: "Multiple Choice",
          ordinal: 0,
          render: {
            kind: "multiple_choice",
            question: "{{front}}{{stem_media}}",
            answer: "{{choice_1}}",
            choice_fields: Array.from(
              { length: 12 },
              (_, index) => `choice_${index + 1}`,
            ),
            correct_field: "correct",
          },
        },
      ],
    },
  };
  const created = await request.post("/v1/import/note-type", {
    data: { content: JSON.stringify(noteType) },
  });
  expect(created.ok()).toBe(true);

  const header = [
    ...Array.from({ length: 21 }, (_, index) => `Field ${index + 1}`),
    "note_type",
    "tags",
    "guid",
    "importance",
    "retention",
  ].join("\t");
  const rows = [
    header,
    ["Basic", "Basic question", ...Array.from({ length: 19 }, () => ""), "Basic", "", "", "", ""].join("\t"),
    [
      "Uworld question",
      ...Array.from({ length: 20 }, (_, index) => `value ${index + 2}`),
      "Uworld Qbank",
      "",
      "",
      "a",
      "",
    ].join("\t"),
  ];

  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();
  await panel.getByTestId("import-file-input").setInputFiles({
    name: "wide.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(`${rows.join("\n")}\n`),
  });

  const selects = panel.getByTestId("mapping-fields").locator("select");
  await expect(selects).toHaveCount(21);
  await expect(selects.nth(20)).toHaveValue("20");
  await expect(panel.getByTestId("mapping-preview")).toContainText(
    "Field 21",
  );
});

test("a single-type file with a note-type column uses its field names", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await panel.getByTestId("import-file-input").setInputFiles({
    name: "typed.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(
      "front\tback\tnote_type\nTyped question\tTyped answer\tBasic\nSecond question\tSecond answer\tBasic\n",
    ),
  });

  await expect(panel.getByTestId("mapping-target-field:0")).toContainText(
    "front",
  );
  await expect(panel.getByTestId("mapping-target-field:1")).toContainText(
    "back",
  );
  await expect(panel.getByTestId("field-mapping-mixed-hint")).toHaveCount(0);
  await expect(panel.getByTestId("mapping-preview")).toContainText(
    "Typed question",
  );
});

test("a headerless text file keeps its first row as data", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await panel.getByTestId("import-file-input").setInputFiles({
    name: "biology.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "\r\nWhat is the basic structural and functional unit of life?\tThe cell.\r\nWhich organelle produces most ATP?\tThe mitochondrion.\r\n",
    ),
  });
  await expect(panel.getByTestId("import-header-detected")).toContainText(
    "No column-name row detected",
  );
  await expect(panel.getByTestId("mapping-preview")).toContainText(
    "What is the basic structural",
  );
  await panel.getByTestId("import-button").click();
  await expect(panel.getByTestId("import-report")).toContainText("2 added");
});

test("pasting TSV text imports it as a table", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      "text/plain",
      "Pasted question\tPasted answer\nSecond question\tSecond answer\n",
    );
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.dispatchEvent(event);
  });
  await expect(panel.getByTestId("import-header-detected")).toContainText(
    "No column-name row detected",
  );
  await expect(panel.getByTestId("mapping-preview")).toContainText(
    "Pasted question",
  );
  await panel.getByTestId("import-button").click();
  await expect(panel.getByTestId("import-report")).toContainText("2 added");
});

test("paste is ignored while a file is selected", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await panel.getByTestId("import-file-input").setInputFiles({
    name: "selected.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from("Selected question\tSelected answer\n"),
  });
  await expect(panel.getByTestId("import-file-section")).toContainText(
    "selected.tsv",
  );
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "Pasted question\tPasted answer\n");
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.dispatchEvent(event);
  });
  await expect(panel.getByTestId("import-file-section")).toContainText(
    "selected.tsv",
  );
  await expect(panel.getByTestId("mapping-preview")).not.toContainText(
    "Pasted question",
  );
});

test("the field mapping preview caps rows and truncates long cells", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import / export", exact: true })
    .click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();
  await panel.getByTestId("transfer-tab-import").click();

  const longValue = "L".repeat(120);
  const rows = Array.from(
    { length: 12 },
    (_, index) => `${index === 0 ? longValue : `question ${index}`}\tanswer ${index}`,
  );
  await panel.getByTestId("import-file-input").setInputFiles({
    name: "many.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(`front\tback\n${rows.join("\n")}\n`),
  });

  const preview = panel.getByTestId("mapping-preview");
  await expect(preview).toBeVisible();
  const wrap = panel.getByTestId("mapping-preview-wrap");
  expect(
    await wrap.evaluate(
      (element) => getComputedStyle(element).overflowX === "auto",
    ),
  ).toBe(true);

  const rowCount = await preview.locator("tbody tr").count();
  expect(rowCount).toBeGreaterThan(0);
  expect(rowCount).toBeLessThanOrEqual(10);

  const frontHeader = preview
    .locator("thead th")
    .filter({ hasText: "front" })
    .first();
  const frontIndex = await frontHeader.evaluate((element) =>
    Array.from(element.parentElement?.children ?? []).indexOf(element),
  );
  const firstRow = preview.locator("tbody tr").first();
  const longCell = firstRow.locator("td").nth(frontIndex);
  await expect(longCell).toHaveAttribute("title", longValue);
  const longSpan = longCell.locator("span");
  expect(
    await longSpan.evaluate(
      (element) => getComputedStyle(element).textOverflow,
    ),
  ).toBe("ellipsis");
  expect(
    await longSpan.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
});

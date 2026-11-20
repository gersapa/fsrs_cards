import { expect, test } from "./fixtures/test";

test("the import report downloads its full log and opens a group in the Browser", async ({
  page,
}) => {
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
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();

  await transfer.getByTestId("import-file-input").setInputFiles({
    name: "report.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(
      "front\tback\nreport question 1\tanswer 1\nreport question 2\tanswer 2\nreport question 3\tanswer 3\n",
    ),
  });
  await expect(transfer.getByTestId("mapping-preview")).toBeVisible();
  await transfer.getByTestId("import-button").click();
  await expect(transfer.getByTestId("import-report")).toContainText("3 added");
  await expect(transfer.getByTestId("import-group-new")).toContainText("3");
  await transfer.getByTestId("import-group-new").locator("summary").click();

  await transfer.getByTestId("import-log-download").click();
  await expect(transfer.getByTestId("import-log-notice")).toContainText(
    "folder you chose",
  );
  const picker = await page.evaluate(
    () =>
      (
        window as unknown as {
          __pickerOptions?: { suggestedName?: string };
        }
      ).__pickerOptions,
  );
  expect(picker?.suggestedName).toMatch(/^import-log-\d{8}\.csv$/);
  const logText = await page.evaluate(
    () =>
      (window as unknown as { __savedText?: string }).__savedText ?? "",
  );
  expect(logText.split("\n")[0]).toBe(
    "row,action,note_id,guid,note_type,deck,code,message",
  );
  const logLines = logText.trim().split("\n");
  expect(logLines).toHaveLength(4);
  expect(logLines[1]).toContain(",new,");

  await transfer.getByTestId("import-show-new").click();
  const browser = page.getByTestId("browse-panel");
  await expect(browser).toBeVisible();
  await expect(browser.getByTestId("browse-note-scope")).toContainText(
    "Showing 3 imported notes",
  );
  await expect(browser).toContainText("report question 1");

  await browser.getByTestId("browse-note-scope-clear").click();
  await expect(browser.getByTestId("browse-note-scope")).toHaveCount(0);
});

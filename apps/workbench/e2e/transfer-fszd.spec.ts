import { expect, test } from "./fixtures/test";

test("deck archive exports a picked location and imports back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const target = window as unknown as {
      showSaveFilePicker?: (options: {
        suggestedName: string;
      }) => Promise<unknown>;
      __fszdPicker?: unknown;
      __fszdChunks?: ArrayBuffer[];
    };
    target.__fszdChunks = [];
    target.showSaveFilePicker = async (options) => {
      target.__fszdPicker = options;
      return {
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (data: BufferSource) => {
            const view =
              data instanceof ArrayBuffer
                ? data
                : data.buffer.slice(
                    data.byteOffset,
                    data.byteOffset + data.byteLength,
                  );
            target.__fszdChunks?.push(view as ArrayBuffer);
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

  await panel.getByTestId("transfer-tab-import").click();
  await panel.getByTestId("import-file-input").setInputFiles({
    name: "rows.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from("front\tback\nFSZD question\tFSZD answer\n"),
  });
  await expect(panel.getByTestId("mapping-preview")).toBeVisible();
  await panel.getByTestId("import-button").click();
  await expect(panel.getByTestId("import-report")).toContainText("1 added");

  await panel.getByTestId("transfer-tab-export").click();
  await panel.getByTestId("export-format-fszd").click();
  await panel.getByTestId("export-button").click();
  await expect(panel.getByTestId("export-result")).toContainText("Exported");

  const picker = await page.evaluate(
    () =>
      (
        window as unknown as {
          __fszdPicker?: { suggestedName?: string };
        }
      ).__fszdPicker,
  );
  expect(picker?.suggestedName).toMatch(/\.fszd$/);
  const chunks = await page.evaluate(
    () =>
      (
        window as unknown as { __fszdChunks?: ArrayBuffer[] }
      ).__fszdChunks?.map((chunk) => Array.from(new Uint8Array(chunk))) ?? [],
  );
  const buffer = Buffer.concat(
    chunks.map((chunk) => Buffer.from(chunk)),
  );
  expect(buffer.byteLength).toBeGreaterThan(0);

  await panel.getByTestId("transfer-tab-import").click();
  await panel.getByTestId("import-file-input").setInputFiles({
    name: "deck.fszd",
    mimeType: "application/zip",
    buffer,
  });
  await expect(panel.getByTestId("import-preflight")).toContainText(
    "Deck archive",
  );
  await panel.getByTestId("import-button").click();
  await expect(panel.getByTestId("import-report")).toBeVisible();
  await expect(panel.getByTestId("import-groups")).toBeVisible();
});

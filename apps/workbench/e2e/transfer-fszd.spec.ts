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

  await panel.getByTestId("import-tab").click();
  await panel.getByTestId("csv-file-input").setInputFiles({
    name: "rows.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("front,back\nFSZD question,FSZD answer\n"),
  });
  await expect(panel.getByTestId("import-preview")).toBeVisible();
  await panel.getByTestId("import-button").click();
  await expect(panel.getByTestId("import-report")).toContainText("1 added");

  await panel.getByTestId("export-tab").click();
  const exporter = panel.getByTestId("deck-archive-export");
  await expect(exporter).toBeVisible();
  await expect(exporter).toContainText("Deck archive (.fszd)");
  await exporter.getByTestId("fszd-export-button").click();
  await expect(exporter).toContainText("Saved");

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

  await panel.getByTestId("import-tab").click();
  const importer = panel.getByTestId("deck-archive-import");
  await expect(importer).toBeVisible();
  await importer.getByTestId("fszd-file-input").setInputFiles({
    name: "deck.fszd",
    mimeType: "application/zip",
    buffer,
  });
  await expect(importer).toContainText("notes");
  await importer.getByTestId("fszd-import-button").click();
  await expect(importer.getByTestId("fszd-import-report")).toBeVisible();
});

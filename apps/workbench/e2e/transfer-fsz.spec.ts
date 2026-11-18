import { expect, test } from "./fixtures/test";

test("full collection export offers full/fresh modes and inspects an archive", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Import / export" })
    .click();
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();

  await transfer.getByTestId("export-tab").click();
  const block = transfer.getByTestId("fsz-export");
  await expect(block).toBeVisible();
  await expect(block).toContainText("Full collection (.fsz)");
  await expect(block.getByTestId("fsz-export-summary")).toContainText("cards");

  await block.getByTestId("fsz-export-mode").selectOption("fresh");
  await expect(block.getByTestId("fsz-fresh-warning")).toContainText(
    "cards become new",
  );

  const exported = await request.post("/v1/export/fsz", {
    data: { mode: "full", include_media: false, progress_id: null },
  });
  expect(exported.ok()).toBeTruthy();
  const buffer = await exported.body();

  await transfer.getByTestId("import-tab").click();
  const importer = transfer.getByTestId("fsz-import");
  await expect(importer).toBeVisible();
  await importer.getByTestId("fsz-file-input").setInputFiles({
    name: "collection.fsz",
    mimeType: "application/zip",
    buffer,
  });
  await expect(importer.getByTestId("fsz-summary")).toContainText(
    "Full collection",
  );
  await expect(importer.getByTestId("fsz-summary")).toContainText("notes");
});

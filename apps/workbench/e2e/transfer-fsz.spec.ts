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

  await transfer.getByTestId("transfer-tab-export").click();
  await transfer.getByTestId("export-format-fsz").click();
  await expect(transfer.getByTestId("export-summary")).toContainText("cards");

  await transfer.getByTestId("export-mode").selectOption("fresh");
  await expect(transfer.getByTestId("export-fresh-warning")).toContainText(
    "cards become new",
  );

  const exported = await request.post("/v1/export/fsz", {
    data: { mode: "full", include_media: false, progress_id: null },
  });
  expect(exported.ok()).toBeTruthy();
  const buffer = await exported.body();

  await transfer.getByTestId("transfer-tab-import").click();
  await transfer.getByTestId("import-file-input").setInputFiles({
    name: "collection.fsz",
    mimeType: "application/zip",
    buffer,
  });
  await expect(transfer.getByTestId("import-preflight")).toContainText(
    "Collection archive",
  );
  await expect(transfer.getByTestId("import-preflight")).toContainText("notes");
});

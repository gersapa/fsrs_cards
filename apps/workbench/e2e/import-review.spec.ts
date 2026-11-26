import { expect, test } from "./fixtures/test";

import { dismissReviewSummary } from "./support/review";


test("imported CSV questions refresh the library and can be reviewed", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const name = `Imported ${Date.now()}`;
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: decks[0]?.preset_id },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await page.getByTestId("contextual-sidebar").getByRole("button", { name: "Import / export" }).click();
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();

  await transfer.getByTestId("import-file-input").setInputFiles({
    name: "sample-cards.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(
      "front\tback\ttags\timportance\n" +
        "What is the capital of France?\tParis\tgeography,europe\tc\n" +
        "What is 7 x 8?\t56\tmath\tb\n" +
        "Which organ pumps blood?\tThe heart\tbiology\ta\n" +
        "What does HTTP stand for?\tHyperText Transfer Protocol\tcomputing\tc\n",
    ),
  });
  await expect(transfer.getByTestId("mapping-preview")).toContainText(
    "capital of France",
  );
  await transfer.getByTestId("import-deck").selectOption({ label: name });
  const importButton = transfer.getByTestId("import-button");
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(transfer.getByTestId("import-report")).toContainText("4 added");

  // Panes replace each other, so the post-import review action comes first.
  await transfer.getByTestId("review-imported").click();
  await expect(page.getByTestId("review-panel")).toBeVisible();

  await page.getByTestId("notes-shortcut").click();
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "Open…", exact: true }).click();
  await notes.getByLabel("Search notes").fill("capital of France");
  await expect(
    notes.getByRole("button", { name: /What is the capital of France\?/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  const browser = page.getByTestId("browser-panel");
  await browser.getByLabel("Scope deck").selectOption({ label: name });
  await browser.getByLabel("Randomization mode").selectOption("off");
  await browser.getByLabel("New cards", { exact: true }).fill("100");
  await browser.getByRole("button", { name: "Start set" }).click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await dismissReviewSummary(page);
  for (let index = 0; index < 4; index += 1) {
    await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
    await review.getByRole("button", { name: "Show answer" }).click();
    await review.getByRole("button", { name: /Good/ }).click();
  }
  await expect(
    review.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
});

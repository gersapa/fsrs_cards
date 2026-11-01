import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

test("imported CSV questions refresh the library and can be reviewed", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const name = `Imported ${Date.now()}`;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name, preset_id: decks[0]?.preset_id },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await page.getByTestId("contextual-sidebar").getByRole("button", { name: "Import / export" }).click();
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();
  await transfer.getByLabel("Deck").selectOption({ label: name });

  await transfer
    .getByTestId("csv-file-input")
    .setInputFiles("src/panels/transfer/sample-cards.csv");
  await expect(transfer.getByLabel("CSV payload")).toHaveValue(/capital of France/);

  await transfer.getByRole("button", { name: "Load sample CSV" }).click();
  await transfer.getByRole("button", { name: "Import CSV" }).click();
  await expect(transfer.getByText("Imported 4 row(s)")).toBeVisible();

  await page.locator(".dv-tab", { hasText: "Notes" }).click();
  await notes.getByRole("button", { name: "Open note…" }).click();
  await notes.getByLabel("Search notes").fill("capital of France");
  await expect(
    notes.getByRole("button", { name: /What is the capital of France\?/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.locator(".dv-tab", { hasText: "Import / Export" }).click();
  await transfer.getByTestId("review-imported").click();
  await expect(page.getByTestId("review-panel")).toBeVisible();

  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await page.getByRole("button", { name: "Browse & start session" }).click();
  const browser = page.getByTestId("browser-panel");
  await browser.getByLabel("Scope deck").selectOption({ label: name });
  await browser.getByLabel("Randomization mode").selectOption("off");
  await browser.getByLabel("New cards", { exact: true }).fill("100");
  await browser.getByRole("button", { name: "Start normal session" }).click();
  await expect(browser.getByText(/planned cards/)).toBeVisible();

  await page.locator(".dv-tab", { hasText: "Review" }).click();
  const review = page.getByTestId("review-panel");
  for (let index = 0; index < 4; index += 1) {
    await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
    await review.getByRole("button", { name: "Show answer" }).click();
    await review.getByRole("button", { name: /Good/ }).click();
  }
  await expect(page.getByText(/ended with/)).toBeVisible();
});

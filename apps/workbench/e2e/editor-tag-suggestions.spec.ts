import { expect, test, type Page } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

const SUGGESTIONS = {
  tags: [
    { name: "alpha", score: 0.9, support: 4 },
    { name: "beta", score: 0.8, support: 3 },
  ],
  decks: [],
  indexed: 20,
  total: 20,
  coverage: 1,
};

async function stubSuggestions(page: Page) {
  await page.route("**/api/v1/retrieval/suggest", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(SUGGESTIONS),
    }),
  );
}

test("the note editor shows click-to-add tag chips and hides tags already present", async ({
  page,
  request,
}) => {
  await stubSuggestions(page);

  const token = `Editor suggestions ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes
    .getByRole("textbox", { name: /front/i })
    .fill(`${token} asks about cells`);

  const row = notes.getByTestId("note-tag-suggestions");
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(
    row.getByRole("button", { name: "Add tag alpha to note" }),
  ).toBeVisible();
  await expect(
    row.getByRole("button", { name: "Add tag beta to note" }),
  ).toBeVisible();

  // A tag already typed into the field is not offered again, regardless of case.
  const tags = notes.getByRole("textbox", { name: "Tags", exact: true });
  await tags.fill("ALPHA");
  await expect(
    row.getByRole("button", { name: "Add tag alpha to note" }),
  ).toHaveCount(0);
  await expect(
    row.getByRole("button", { name: "Add tag beta to note" }),
  ).toBeVisible();

  // Clicking appends; the consumed chip disappears and focus returns to the input.
  await row.getByRole("button", { name: "Add tag beta to note" }).click();
  await expect(tags).toHaveValue("ALPHA, beta");
  await expect(tags).toBeFocused();
  await expect(row).toHaveCount(0);

  await notes.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notes.getByLabel("Note type")).toBeEnabled();

  const response = await request.get(`${API}/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    items: Array<{ tags: string[] }>;
  };
  expect(body.items[0]!.tags).toEqual(["alpha", "beta"]);
});

test("the settings toggle hides editor tag suggestions", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/v1/retrieval/suggest", (route) => {
    requests += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(SUGGESTIONS),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = page.getByTestId("editor-tag-suggestion-toggle");
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  expect(
    await page.evaluate(() =>
      localStorage.getItem("fsrs-cards.tag-suggestions.v1"),
    ),
  ).toBe('{"editorChips":false}');

  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes
    .getByRole("textbox", { name: /front/i })
    .fill("A semantic question that should not show chips");
  await page.waitForTimeout(1500);
  expect(requests).toBe(0);
  await expect(notes.getByTestId("note-tag-suggestions")).toHaveCount(0);
});

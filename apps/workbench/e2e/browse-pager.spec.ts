import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openPanelFromSidebar,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";


// The suite shares one library; earlier files leave more cards than the
// default 100-row page. A wider page keeps rows created by a test on page one
// when the test asserts them without first searching.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 200 }),
    );
  });
});

/** The editor setting follows the account, so tests must not inherit a pane. */
async function resetBrowserEditorSetting(
  request: import("@playwright/test").APIRequestContext,
) {
  const settings = (await (await request.get(`/v1/settings`)).json()) as {
    version: number;
  };
  const response = await request.patch(`/v1/settings`, {
    data: {
      version: settings.version,
      browser: { editor_open: false },
    },
  });
  expect(response.ok()).toBeTruthy();
}

/** No-op drops keep the selection, so the button may read Select none. */
async function ensureAllSelected(browse: Locator) {
  const button = browse.getByRole("button", {
    name: /^Select (all|none)$/,
  });
  if ((await button.innerText()).trim() === "Select all") {
    await button.click();
  }
}

test("the pager lives in the top toolbar and moves pages", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const front = `Pager card ${stamp}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: decks[0]!.deck_id,
      fields: { front, back: "Pager answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  const seeded = (await (
    await request.get(
      `/v1/browser/cards?query=${encodeURIComponent(`front:${stamp}`)}&sort=sort_field&direction=asc&limit=1&offset=0`,
    )
  ).json()) as { items: Array<Record<string, unknown>> };
  expect(seeded.items.length).toBeGreaterThan(0);
  const template = seeded.items[0]!;
  const cardId = (index: number) =>
    `${String(template.card_id).slice(0, -12)}${(index + 1)
      .toString(16)
      .padStart(12, "0")}`;

  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 50 }),
    );
  });
  // A synthetic three-page result proves the pager's placement and handlers
  // without growing the shared library past the other tests' page size.
  await page.route("**/v1/browser/cards**", async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    const total = 120;
    const count = Math.max(0, Math.min(limit, total - offset));
    await route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, index) => ({
          ...template,
          card_id: cardId(offset + index),
        })),
        limit,
        offset,
        total,
      },
    });
  });

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const pager = browse.getByTestId("browse-pager");
  await expect(pager).toBeVisible();
  await expect(browse).toContainText("1–50 of 120");
  const previous = pager.getByRole("button", { name: "Previous" });
  const next = pager.getByRole("button", { name: "Next" });
  await expect(previous).toBeDisabled();

  // The grid reports the whole page but only mounts the visible window.
  const table = browse.locator("table");
  await expect(table).toHaveAttribute("aria-rowcount", "51");
  const rendered = browse.locator("tbody tr[data-card-id]");
  await expect.poll(() => rendered.count()).toBeGreaterThan(0);
  expect(await rendered.count()).toBeLessThan(50);

  await next.click();
  await expect(browse).toContainText("51–100 of 120");
  await expect(previous).toBeEnabled();

  await next.click();
  await expect(browse).toContainText("101–120 of 120");
  await expect(table).toHaveAttribute("aria-rowcount", "21");
  expect(await rendered.count()).toBeLessThanOrEqual(20);
  await expect(next).toBeDisabled();
});

test("select all matching spans pages while the table keeps one page", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await resetBrowserEditorSetting(request);
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: decks[0]!.deck_id,
      fields: { front: `Match set ${stamp}`, back: "Answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  const seeded = (await (
    await request.get(
      `/v1/browser/cards?query=${encodeURIComponent(`front:${stamp}`)}&limit=1&offset=0`,
    )
  ).json()) as { items: Array<Record<string, unknown>> };
  const template = seeded.items[0]!;
  const cardId = (index: number) =>
    `${String(template.card_id).slice(0, -12)}${(index + 1)
      .toString(16)
      .padStart(12, "0")}`;

  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 50 }),
    );
  });
  await page.route("**/v1/browser/cards**", async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    const total = 120;
    const count = Math.max(0, Math.min(limit, total - offset));
    await route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, index) => ({
          ...template,
          card_id: cardId(offset + index),
        })),
        limit,
        offset,
        total,
      },
    });
  });

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const count = browse.getByTestId("browse-selection-count");
  await expect(browse).toContainText("1–50 of 120");

  await browse.getByTestId("browse-select-matching").click();
  await expect(count).toHaveText("All 120 matching cards selected");

  await browse
    .getByTestId("browse-pager")
    .getByRole("button", { name: "Next" })
    .click();
  await expect(browse).toContainText("51–100 of 120");
  await expect(count).toHaveText("All 120 matching cards selected");

  await browse.getByRole("button", { name: "Select none" }).click();
  await expect(count).toHaveText("0 of 120 cards selected");
  await expect(browse.getByTestId("browse-select-matching")).toBeVisible();
});

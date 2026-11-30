import { expect, test, type Locator } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

// The Browse table renders only the rows inside the scroll viewport. These
// tests mock a 1,000-row page so the rendered DOM stays small while the grid
// still reports the whole page.
const TOTAL = 1000;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 1000 }),
    );
  });
});

function activeRowIndex(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active instanceof Element
      ? active.getAttribute("aria-rowindex")
      : null;
  });
}

async function dragTo(
  page: import("@playwright/test").Page,
  source: Locator,
  target: Locator,
) {
  await source.evaluate((node) => {
    const transfer = new DataTransfer();
    (window as unknown as { __testDrag?: DataTransfer }).__testDrag = transfer;
    node.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
    );
  });
  await page.waitForTimeout(50);
  await target.evaluate((node) => {
    const transfer = (window as unknown as { __testDrag?: DataTransfer })
      .__testDrag;
    node.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
  });
  await page.waitForTimeout(50);
  await target.evaluate((node) => {
    const transfer = (window as unknown as { __testDrag?: DataTransfer })
      .__testDrag;
    node.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
  });
  await source.evaluate((node) => {
    node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
  });
}

test("the Browse table virtualizes a 1,000-row page", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const front = `Virtual card ${stamp}`;
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
  }>;
  const defaultDeck = decks[0]!;
  const targetName = `Virtual target ${stamp}`;
  const targetDeck = await request.post(`/v1/decks`, {
    data: { name: targetName, preset_id: defaultDeck.preset_id },
  });
  expect(targetDeck.ok()).toBeTruthy();

  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: defaultDeck.deck_id,
      fields: { front, back: "Virtual answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  const seeded = (await (
    await request.get(
      `/v1/browser/cards?query=${encodeURIComponent(`front:${stamp}`)}&limit=1&offset=0`,
    )
  ).json()) as { items: Array<Record<string, unknown>> };
  expect(seeded.items.length).toBeGreaterThan(0);
  const template = seeded.items[0]!;
  const cardId = (index: number) =>
    `${String(template.card_id).slice(0, -12)}${(index + 1)
      .toString(16)
      .padStart(12, "0")}`;

  await page.route("**/v1/browser/cards**", async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? TOTAL);
    const count = Math.max(0, Math.min(limit, TOTAL - offset));
    await route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, index) => ({
          ...template,
          card_id: cardId(offset + index),
        })),
        limit,
        offset,
        total: TOTAL,
      },
    });
  });

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const table = browse.locator("table");
  const rows = browse.locator("tbody tr[data-card-id]");
  const wrap = browse.getByTestId("browse-table-wrap");

  // The grid reports every row; the DOM only holds the window.
  await expect(table).toHaveAttribute("aria-rowcount", String(TOTAL + 1));
  // The page holds every row, so the toolbar shows the total, not a range.
  await expect(browse).toContainText("1000 cards");
  await expect.poll(() => rows.count()).toBeGreaterThan(0);
  const initialCount = await rows.count();
  expect(initialCount).toBeLessThan(TOTAL);
  expect(await rows.first().getAttribute("data-card-id")).toBe(cardId(0));

  // Selection still spans the whole page, not just the rendered window.
  await browse.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(browse.getByTestId("browse-selection-count")).toHaveText(
    "1000 of 1000 cards selected",
  );
  await browse.getByRole("button", { name: "Select none", exact: true }).click();

  // Scrolling moves the window; the row count stays bounded.
  const firstId = await rows.first().getAttribute("data-card-id");
  await wrap.evaluate((node) => {
    node.scrollTop = node.scrollHeight / 2;
  });
  await expect
    .poll(() => rows.first().getAttribute("data-card-id"))
    .not.toBe(firstId);
  expect(await rows.count()).toBeLessThan(200);
  expect(
    await wrap.evaluate((node) => node.scrollHeight),
  ).toBeGreaterThan(5000);

  // Home/End/PageDown reveal and focus the expected logical rows.
  await rows.first().click();
  await page.keyboard.press("End");
  await expect.poll(() => activeRowIndex(page)).toBe(String(TOTAL + 1));
  await page.keyboard.press("Home");
  await expect.poll(() => activeRowIndex(page)).toBe("2");
  await page.keyboard.press("PageDown");
  await expect
    .poll(async () => Number(await activeRowIndex(page)))
    .toBeGreaterThan(2);

  // A row reached by scrolling still supports the context menu and preview.
  await wrap.evaluate((node) => {
    node.scrollTop = node.scrollHeight * 0.4;
  });
  await expect.poll(() => rows.count()).toBeGreaterThan(12);
  // Row 10 is safely inside the viewport: the first rows are overscan above it.
  const target = rows.nth(10);
  await target.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Card actions" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Leave the row first: the context menu cancelled the pending dwell, and a
  // move back onto the row starts a fresh one.
  await page.mouse.move(4, 4);
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 3 });
  const preview = page.getByTestId("browse-row-preview");
  await expect(preview).toBeVisible({ timeout: 3000 });
  await expect(preview).toContainText(front);
  await page.mouse.move(4, 4);

  // Drag a visible row: the window freezes so the source stays mounted.
  await target.click();
  await expect(browse.getByTestId("browse-selection-count")).toHaveText(
    "1 of 1000 cards selected",
  );
  await dragTo(
    page,
    target,
    browse.locator(`[data-deck-path="${targetName}"]`),
  );
  // One card is below the confirmation threshold, so the move applies at once.
  await expect(
    browse.getByText(`Moved 1 note to ${targetName}.`),
  ).toBeVisible();
});

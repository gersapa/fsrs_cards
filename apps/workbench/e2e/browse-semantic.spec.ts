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

test("search controls carry short tooltips and gate semantic availability", async ({
  page,
}) => {
  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: false,
        model_id: null,
        dimension: null,
        indexed: 0,
        total: 0,
        stale: 0,
        coverage: 0,
      },
    }),
  );
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();

  await expect(
    browse.getByRole("button", { name: "Search", exact: true }),
  ).toHaveAttribute("title", "Search now (Enter)");
  await expect(
    browse.getByRole("button", { name: "Clear", exact: true }),
  ).toHaveAttribute("title", "Clear the search");
  await expect(
    browse.getByRole("button", { name: "Live search" }),
  ).toHaveAttribute("title", /Live search/);

  const meaning = browse.getByLabel("Search by meaning");
  await expect(meaning).toBeDisabled();
  await expect(meaning).toHaveAttribute(
    "placeholder",
    "Semantic search unavailable",
  );
});

test("the search field split is draggable, keyboard-adjustable, and remembered", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  const handle = browse.getByTestId("browse-search-split");
  const keyword = browse.getByLabel("Search cards");
  const meaning = browse.getByLabel("Search by meaning");

  await expect(handle).toBeVisible();
  await expect(handle).toHaveAttribute("aria-valuenow", "50");
  await expect(
    browse.getByRole("button", { name: "Search", exact: true }),
  ).toHaveText("Go");

  const keywordBefore = (await keyword.boundingBox())!;
  const meaningBefore = (await meaning.boundingBox())!;
  const stripe = (await handle.boundingBox())!;
  const x = stripe.x + stripe.width / 2;
  const y = stripe.y + stripe.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(async () => (await keyword.boundingBox())?.width ?? 0)
    .toBeGreaterThan(keywordBefore.width + 20);
  await expect
    .poll(async () => (await meaning.boundingBox())?.width ?? 0)
    .toBeLessThan(meaningBefore.width - 20);
  await expect
    .poll(async () => Number(await handle.getAttribute("aria-valuenow")))
    .toBeGreaterThan(50);
  const draggedValue = Number(await handle.getAttribute("aria-valuenow"));

  // The divider is keyboard-adjustable and saves the new split.
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  const keyboardValue = Number(await handle.getAttribute("aria-valuenow"));
  expect(keyboardValue).toBeLessThan(draggedValue);

  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded.getByTestId("browse-search-split")).toHaveAttribute(
    "aria-valuenow",
    String(keyboardValue),
  );
});

test("the meaning field indexes, filters the table, and leaves the sidebar live", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string) => {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
      },
    });
    expect(created.ok()).toBeTruthy();
    return (await created.json()) as {
      note_id: string;
      cards: Array<{ card_id: string }>;
    };
  };
  const targetFront = `Semantic browse target ${stamp}`;
  const otherFront = `Semantic browse other ${stamp}`;
  const target = await createNote(targetFront);
  await createNote(otherFront);
  let indexed = 0;

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed,
        total: 2,
        stale: 2 - indexed,
        coverage: indexed / 2,
      },
    }),
  );
  await page.route("**/v1/retrieval/search", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            note_id: target.note_id,
            deck_id: deckId,
            note_type: "basic",
            fields: { front: targetFront, back: `Answer ${targetFront}` },
            tags: [],
            score: 0.93,
          },
        ],
        indexed: 2,
        total: 2,
        coverage: 1,
      },
    }),
  );
  await page.route("**/v1/retrieval/index", (route) => {
    indexed = 2;
    return route.fulfill({
      json: {
        processed: 2,
        indexed: 2,
        total: 2,
        remaining: 0,
        model_id: "test",
      },
    });
  });

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  // New notes sort last in the shared library; narrow the list so the rendered
  // window contains this test's pair.
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${stamp}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: targetFront })).toHaveCount(
    1,
  );
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    1,
  );

  const meaning = browse.getByLabel("Search by meaning");
  await expect(meaning).toBeEnabled();
  await meaning.fill("semantic question");
  await meaning.press("Enter");
  await expect(browse).toContainText("Semantic index: 0/2");
  await browse.getByRole("button", { name: "Manage index…" }).click();
  const semanticDialog = page.getByTestId("semantic-index-dialog");
  await expect(semanticDialog).toBeVisible();
  await semanticDialog.getByTestId("semantic-index-build").click();
  await expect(
    semanticDialog.getByRole("button", { name: "Close" }),
  ).toBeEnabled();
  await semanticDialog.getByRole("button", { name: "Close" }).click();
  await expect(browse).not.toContainText("Semantic index: 0/2", {
    timeout: 30_000,
  });
  await expect(browse.locator("tbody tr", { hasText: targetFront })).toHaveCount(
    1,
  );
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    0,
  );

  // The tree stays live: a deck click edits the grammar layer, not the meaning.
  const deckFilter = browse
    .getByRole("button", { name: /^Default \(/ })
    .first();
  await expect(deckFilter).not.toHaveAttribute("aria-disabled", "true");
  await deckFilter.click();
  await expect(meaning).toHaveValue("semantic question");
  await expect(browse.getByLabel("Search cards")).toHaveValue("deck:Default");
  await expect(browse.locator("tbody tr", { hasText: targetFront })).toHaveCount(
    1,
  );

  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(meaning).toHaveValue("");
  // Clearing restores the whole library; narrow again to render this note.
  await search.fill(`front:${stamp}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    1,
  );
});

test("meaning ranking applies the configured limit and grammar scope", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string) => {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
      },
    });
    expect(created.ok()).toBeTruthy();
    return (await created.json()) as { note_id: string };
  };
  const zebraFront = `Zebra semantic ${stamp}`;
  const alphaFront = `Alpha semantic ${stamp}`;
  const zebra = await createNote(zebraFront);
  const alpha = await createNote(alphaFront);

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 2,
        total: 2,
        stale: 0,
        coverage: 1,
      },
    }),
  );
  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/v1/retrieval/search", (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    bodies.push(body);
    const threshold =
      typeof body.min_score === "number" ? body.min_score : undefined;
    const items = [
      {
        note_id: zebra.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: zebraFront, back: `Answer ${zebraFront}` },
        tags: [],
        score: 0.9,
      },
      {
        note_id: alpha.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: alphaFront, back: `Answer ${alphaFront}` },
        tags: [],
        score: 0.4,
      },
    ].filter((item) => threshold === undefined || item.score >= threshold);
    return route.fulfill({
      json: { items, indexed: 2, total: 2, coverage: 1 },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({
        semanticLimit: 50,
        minSimilarity: 0,
        pageSize: 100,
        indexBatchSize: 100,
      }),
    );
  });

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");

  const meaning = browse.getByLabel("Search by meaning");
  await meaning.fill("semantic ranking");
  await meaning.press("Enter");
  const rows = browse.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(zebraFront);
  await expect(rows.first()).toContainText("#1 · 90%");
  await expect(rows.nth(1)).toContainText(alphaFront);
  await expect(rows.nth(1)).toContainText("#2 · 40%");
  await expect
    .poll(() => bodies.at(-1))
    .toMatchObject({ limit: 50, filter: "", query: "semantic ranking" });

  // The tree edits the grammar layer; the meaning stays and the retrieval
  // filter becomes that grammar.
  await browse
    .getByRole("button", { name: /^Default \(/ })
    .first()
    .click();
  await expect(meaning).toHaveValue("semantic ranking");
  await expect(browse.getByLabel("Search cards")).toHaveValue("deck:Default");
  await expect.poll(() => bodies.at(-1)?.filter).toBe("deck:Default");
});

test("minimum similarity hides weak semantic matches", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string) => {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
      },
    });
    expect(created.ok()).toBeTruthy();
    return (await created.json()) as { note_id: string };
  };
  const strongFront = `Strong semantic ${stamp}`;
  const weakFront = `Weak semantic ${stamp}`;
  const strong = await createNote(strongFront);
  const weak = await createNote(weakFront);

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 2,
        total: 2,
        stale: 0,
        coverage: 1,
      },
    }),
  );
  let lastBody: Record<string, unknown> = {};
  await page.route("**/v1/retrieval/search", (route) => {
    lastBody = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const threshold =
      typeof lastBody.min_score === "number" ? lastBody.min_score : undefined;
    const items = [
      {
        note_id: strong.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: strongFront, back: `Answer ${strongFront}` },
        tags: [],
        score: 0.9,
      },
      {
        note_id: weak.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: weakFront, back: `Answer ${weakFront}` },
        tags: [],
        score: 0.3,
      },
    ].filter((item) => threshold === undefined || item.score >= threshold);
    return route.fulfill({
      json: { items, indexed: 2, total: 2, coverage: 1 },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({
        semanticLimit: 30,
        minSimilarity: 50,
        pageSize: 100,
        indexBatchSize: 100,
      }),
    );
  });

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  const meaning = browse.getByLabel("Search by meaning");
  await meaning.fill("semantic threshold");
  await meaning.press("Enter");

  const rows = browse.locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(strongFront);
  await expect(rows.first()).toContainText("#1 · 90%");
  expect(lastBody.min_score).toBe(0.5);
});


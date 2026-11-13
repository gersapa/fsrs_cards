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

test("a pinned filter survives clearing and scopes the next search", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const tag = `pinned-${stamp}`;
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string, noteTag: string) => {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
        tags: [noteTag],
      },
    });
    expect(created.ok()).toBeTruthy();
  };
  const matchedFront = `Pinned alpha ${stamp}`;
  const otherFront = `Pinned beta ${stamp}`;
  await createNote(matchedFront, tag);
  await createNote(otherFront, `other-${stamp}`);

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const search = browse.getByLabel("Search cards");

  // A previous test on this worker may have left a pin; clear it so the
  // pinned query below is exactly this test's filter.
  const existingPin = browse.getByTestId("browse-pin-bar");
  if ((await existingPin.count()) > 0) {
    await existingPin.getByRole("button", { name: "Unpin search" }).click();
  }

  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );
  await browse.getByTestId("browse-pin-search").click();
  await expect(browse.getByTestId("browse-pin-search")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(search).toHaveValue("");
  await expect(browse.getByTestId("browse-pin-bar")).toContainText("Pinned:");
  await expect(browse.getByTestId("browse-pin-bar")).toContainText(
    `tag:${tag}`,
  );
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    0,
  );

  // Text typed while pinned is ANDed with the pin.
  await search.fill("Pinned alpha");
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
    { timeout: 10_000 },
  );

  // Clear removes only the text; the pinned rows stay.
  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );

  // The pin is remembered across a reload.
  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded).toBeVisible();
  await expect(reloaded.getByTestId("browse-pin-bar")).toContainText(
    `tag:${tag}`,
  );
  await expect(
    reloaded.locator("tbody tr", { hasText: matchedFront }),
  ).toHaveCount(1);

  // Unpin returns the filter to the box; a second Clear widens to all cards.
  await reloaded.getByTestId("browse-pin-search").click();
  await expect(
    reloaded.getByRole("searchbox", { name: "Search cards" }),
  ).toHaveValue(`tag:${tag}`);
  await expect(
    reloaded.locator("tbody tr", { hasText: matchedFront }),
  ).toHaveCount(1);
  await reloaded.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(
    reloaded.locator("tbody tr", { hasText: matchedFront }),
  ).toHaveCount(1);
  await expect(
    reloaded.locator("tbody tr", { hasText: otherFront }),
  ).toHaveCount(1);

  // A sidebar click while pinned changes the pin, not the search box.
  const reloadedSearch = reloaded.getByRole("searchbox", {
    name: "Search cards",
  });
  await reloadedSearch.fill(`tag:${tag}`);
  await reloadedSearch.press("Enter");
  await reloaded.getByTestId("browse-pin-search").click();
  await expect(reloadedSearch).toHaveValue("");
  await reloaded
    .getByRole("button", { name: /^Default \(/ })
    .first()
    .click();
  await expect(reloaded.getByTestId("browse-pin-bar")).toContainText(
    "deck:Default",
  );
  await expect(reloadedSearch).toHaveValue("");
  await expect(
    reloaded.locator("tbody tr", { hasText: otherFront }),
  ).toHaveCount(1);
});


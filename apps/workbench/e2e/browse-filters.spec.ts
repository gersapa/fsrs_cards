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

test("sidebar filter sections drag into a new order and remember it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1024 });
  const openBrowse = async () => {
    await page.goto("/");
    await openActivityPanel(page, "Browse", "Browse");
    await expect(page.getByTestId("browse-panel")).toBeVisible();
    // Decks, note types, and counts load asynchronously and insert rows, so
    // wait for them before measuring drag coordinates.
    await expect(
      page.getByLabel("Browse filters").getByRole("button", {
        name: /^Default/,
      }),
    ).toBeVisible();
  };
  await openBrowse();
  const filters = page.getByLabel("Browse filters");
  const headers = filters.locator(
    "[data-browse-section-title][draggable='true']",
  );
  await expect(headers).toHaveCount(5);
  const order = async () =>
    (await headers.allInnerTexts()).map((text) =>
      text.replace(/[▾▸⠿]/g, "").trim(),
    );
  expect(await order()).toEqual([
    "FLAGS",
    "CARD STATE",
    "DECKS",
    "NOTE TYPES",
    "TAGS",
  ]);

  // Saved Searches and Today stay pinned; only the five content sections move.
  // Dropping on the lower half of a title bar places the section after it.
  // Dispatch the HTML5 drag events directly: the sidebar can be taller than the
  // viewport once the library has many decks, so coordinate-based drags are
  // fragile under a shared E2E library.
  const dragSection = async (from: string, to: string) => {
    const sourceHeader = headers.filter({ hasText: from });
    const targetHeader = headers.filter({ hasText: to });
    const target = targetHeader.locator("xpath=ancestor::section[1]");
    const box = (await target.boundingBox())!;
    const clientY = box.y + box.height * 0.75;
    await sourceHeader.evaluate((node) => {
      const transfer = new DataTransfer();
      (window as unknown as { __testDrag?: DataTransfer }).__testDrag = transfer;
      node.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate(
      (node, y) => {
        const transfer = (window as unknown as { __testDrag?: DataTransfer })
          .__testDrag;
        node.dispatchEvent(
          new DragEvent("dragover", {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientY: y,
          }),
        );
      },
      clientY,
    );
    await page.waitForTimeout(50);
    await target.evaluate(
      (node, y) => {
        const transfer = (window as unknown as { __testDrag?: DataTransfer })
          .__testDrag;
        node.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientY: y,
          }),
        );
      },
      clientY,
    );
    await sourceHeader.evaluate((node) => {
      node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    });
  };
  await dragSection("Flags", "Card State");
  await expect
    .poll(async () => order(), { timeout: 3000 })
    .toEqual([
      "CARD STATE",
      "FLAGS",
      "DECKS",
      "NOTE TYPES",
      "TAGS",
    ]);

  // Tags starts collapsed and stays collapsed through a drag; the order
  // persists in this browser profile.
  await expect(
    filters.getByRole("button", { name: /Tags section$/ }),
  ).toHaveAttribute("aria-expanded", "false");
  await dragSection("Tags", "Card State");
  await openBrowse();
  const reopened = page.getByLabel("Browse filters");
  const reloaded = reopened.locator(
    "[data-browse-section-title][draggable='true']",
  );
  await expect
    .poll(
      async () =>
        (await reloaded.allInnerTexts()).map((text) =>
          text.replace(/[▾▸⠿]/g, "").trim(),
        ),
      { timeout: 3000 },
    )
    .toEqual(["CARD STATE", "TAGS", "FLAGS", "DECKS", "NOTE TYPES"]);
  await expect(
    reopened.getByRole("button", { name: /Tags section$/ }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("section headers toggle and the reset icon clears the search and pin", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  for (const letter of ["A", "B"]) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `Reset ${letter} ${stamp}`, back: "Answer" },
        tags: [],
      },
    });
    expect(created.ok()).toBeTruthy();
  }

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const filters = browse.getByLabel("Browse filters");
  const search = browse.getByLabel("Search cards");
  const flagsTitle = filters.getByRole("button", {
    name: "Flags",
    exact: true,
  });
  const flagsToggle = filters.getByRole("button", { name: /Flags section$/ });
  const resetFlags = filters.getByTestId("browse-section-reset-flags");

  await expect(flagsTitle).toHaveCSS("cursor", "pointer");
  await expect(flagsTitle.locator("span")).toHaveCSS("cursor", "grab");

  await search.fill(String(stamp));
  await search.press("Enter");
  await expect(search).toHaveValue(String(stamp));

  // The reset icon clears the typed query and shows the whole collection.
  await resetFlags.click();
  await expect(search).toHaveValue("");
  await expect(resetFlags).toBeDisabled();

  // The header itself toggles the section and never clears the query.
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "true");
  await flagsTitle.click();
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "false");
  await flagsTitle.click();
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "true");
  await expect(search).toHaveValue("");

  // The chevron toggles as well.
  await search.fill(String(stamp));
  await search.press("Enter");
  await flagsToggle.click();
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "false");
  await expect(search).toHaveValue(String(stamp));

  // The reset icon also releases a pinned scope.
  await browse.getByTestId("browse-pin-search").click();
  await expect(browse.getByTestId("browse-pin-bar")).toBeVisible();
  await filters.getByTestId("browse-section-reset-tags").click();
  await expect(browse.getByTestId("browse-pin-bar")).toHaveCount(0);
  await expect(search).toHaveValue("");
});

test("Untagged selects notes with no tags and inverts with Alt", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  for (const [letter, tags] of [
    ["A", [`untagged-check-${stamp}`]],
    ["B", []],
  ] as const) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `No tag ${letter} ${stamp}`, back: "Answer" },
        tags: [...tags],
      },
    });
    expect(created.ok()).toBeTruthy();
  }

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const filters = browse.getByLabel("Browse filters");
  const search = browse.getByLabel("Search cards");
  const row = (letter: string) =>
    browse.locator("tbody tr", { hasText: `No tag ${letter} ${stamp}` });

  await search.fill(String(stamp));
  await search.press("Enter");
  await expect(row("A")).toBeVisible();
  await expect(row("B")).toBeVisible();

  // Tags starts collapsed; the row lives above the tag tree.
  await filters.getByRole("button", { name: /Tags section$/ }).click();
  const untagged = filters.getByRole("button", {
    name: "Untagged",
    exact: true,
  });
  await untagged.click();
  await expect(search).toHaveValue("-tag:*");
  await expect(untagged).toHaveAttribute("aria-pressed", "true");

  // Ctrl-click ANDs the filter so the seeded rows stay deterministic.
  await filters.getByTestId("browse-section-reset-flags").click();
  await search.fill(String(stamp));
  await search.press("Enter");
  await untagged.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue(`-tag:* ${stamp}`);
  await expect(row("B")).toBeVisible();
  await expect(row("A")).toHaveCount(0);

  // Alt-click means "has at least one tag", not a double negation.
  await filters.getByTestId("browse-section-reset-flags").click();
  await search.fill(String(stamp));
  await search.press("Enter");
  await untagged.click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue(`tag:* ${stamp}`);
  await expect(untagged).toHaveAttribute("aria-pressed", "mixed");
  await expect(untagged.locator("span").last()).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await expect(row("A")).toBeVisible();
  await expect(row("B")).toHaveCount(0);
});

test("facet rows build a multi-select filter", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const filters = browse.getByLabel("Browse filters");
  const search = browse.getByLabel("Search cards");
  const newRow = filters.getByRole("button", { name: /^New \(/ });
  const learningRow = filters.getByRole("button", { name: /^Learning \(/ });
  const reviewRow = filters.getByRole("button", { name: /^Review \(/ });
  const suspendedRow = filters.getByRole("button", { name: /^Suspended \(/ });

  // Ctrl toggles individual values; values in one section OR.
  await newRow.click({ modifiers: ["Control"] });
  await reviewRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("(is:new or is:review)");
  await expect(newRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");

  // Ctrl again removes a value.
  await newRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:review");
  await expect(newRow).toHaveAttribute("aria-pressed", "false");

  // Alt excludes; Ctrl on an excluded value moves it to included.
  await suspendedRow.click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue("is:review -is:suspended");
  await expect(suspendedRow).toHaveAttribute("aria-pressed", "mixed");
  await suspendedRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("(is:review or is:suspended)");
  await expect(suspendedRow).toHaveAttribute("aria-pressed", "true");

  // A plain click starts over.
  await learningRow.click();
  await expect(search).toHaveValue("is:learn");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "false");

  // Typed facet terms re-derive the checks, including another section.
  await search.fill("(is:new or is:review) deck:Default");
  await search.press("Enter");
  await expect(newRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");
  await expect(
    // The row omits the count when the deck is empty; tolerate both forms.
    filters.getByRole("button", { name: /^Default( \(\d+\))?$/ }),
  ).toHaveAttribute("aria-pressed", "true");

  // Opaque text survives a facet click.
  await search.fill("prop:lapses>=2");
  await search.press("Enter");
  await newRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:new prop:lapses>=2");

  // Shift replaces the section's selection with the rendered range and keeps
  // the anchor for a second Shift-click.
  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toHaveValue("");
  await newRow.click({ modifiers: ["Control"] });
  await suspendedRow.click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue(
    "(is:new or is:learn or is:review or is:suspended)",
  );
  await expect(learningRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");
  await newRow.click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue("is:new");

  // A Shift-click in another section adds only the target.
  await filters
    .getByRole("button", { name: /^Default( \(\d+\))?$/ })
    .click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue("is:new deck:Default");
  await expect(
    // The row omits the count when the deck is empty; tolerate both forms.
    filters.getByRole("button", { name: /^Default( \(\d+\))?$/ }),
  ).toHaveAttribute("aria-pressed", "true");
});


test("the filter sidebar collapses and expands all sections and remembers it", async ({
  page,
}) => {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const filters = browse.getByLabel("Browse filters");
  const headers = filters.locator("[data-browse-section-title]");
  await expect(headers).toHaveCount(7);
  const chevrons = filters.locator(
    "[data-browse-section-header] button[aria-expanded]",
  );
  await expect(chevrons).toHaveCount(7);

  const toggle = filters.getByTestId("browse-sections-toggle");
  // Leave the stack in a known expanded state first.
  if (
    (await toggle.getAttribute("aria-label")) === "Expand all sections"
  ) {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute(
    "aria-label",
    "Collapse all sections",
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-label", "Expand all sections");
  for (const chevron of await chevrons.all()) {
    await expect(chevron).toHaveAttribute("aria-expanded", "false");
  }

  // Collapse persists across a workbench reload.
  await page.reload();
  await openActivityPanel(page, "Browse", "Browse");
  const reloaded = page.getByTestId("browse-panel");
  const reloadedFilters = reloaded.getByLabel("Browse filters");
  await expect(
    reloadedFilters.getByTestId("browse-sections-toggle"),
  ).toHaveAttribute("aria-label", "Expand all sections");

  // Expand all leaves a usable stack for the rest of the suite.
  await reloadedFilters.getByTestId("browse-sections-toggle").click();
  for (const chevron of await reloadedFilters
    .locator("[data-browse-section-header] button[aria-expanded]")
    .all()) {
    await expect(chevron).toHaveAttribute("aria-expanded", "true");
  }
});

test("the Tags tree keeps every tag and scrolls the whole section stack", async ({
  page,
}) => {
  const tags = Array.from({ length: 350 }, (_, index) => ({
    name: `uworld::topic::t${String(index).padStart(3, "0")}`,
    note_count: 1,
  }));
  await page.route("**/v1/tags*", (route) =>
    route.fulfill({ json: tags }),
  );

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const filters = browse.getByLabel("Browse filters");
  const tagsTitle = filters.getByRole("button", {
    name: "Tags",
    exact: true,
  });
  const tagsChevron = filters.getByRole("button", {
    name: /Tags section$/,
  });
  if ((await tagsChevron.getAttribute("aria-expanded")) === "false") {
    await tagsTitle.click();
  }
  await expect(tagsChevron).toHaveAttribute("aria-expanded", "true");

  // The old 300-tag cap is gone: a row beyond it is in the tree.
  await expect(filters.getByText("t349 (1)", { exact: true })).toHaveCount(1);

  const body = tagsTitle
    .locator("xpath=ancestor::section[1]")
    .locator("[data-browse-section-body]");
  const bodyMetrics = await body.evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(bodyMetrics.overflowY).toBe("visible");
  expect(bodyMetrics.scrollHeight).toBeLessThanOrEqual(
    bodyMetrics.clientHeight + 1,
  );

  // One scroller for the whole stack, below the fixed search/control row.
  const stack = filters.getByTestId("browse-filter-stack");
  const stackMetrics = await stack.evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(stackMetrics.overflowY).toBe("auto");
  expect(stackMetrics.scrollHeight).toBeGreaterThan(stackMetrics.clientHeight);

  // Section headers stay pinned while their content scrolls.
  const header = tagsTitle.locator("xpath=..");
  const headerStyle = await header.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      position: style.position,
      top: style.top,
      zIndex: style.zIndex,
      background: style.backgroundColor,
    };
  });
  expect(headerStyle.position).toBe("sticky");
  expect(headerStyle.top).toBe("0px");
  expect(headerStyle.zIndex).not.toBe("auto");
  expect(headerStyle.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(headerStyle.background).not.toBe("transparent");
});

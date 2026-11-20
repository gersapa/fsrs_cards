import { expect, test } from "./fixtures/test";


async function openDecks(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar).toBeVisible();
  return sidebar;
}

async function endActiveSession(request: import("@playwright/test").APIRequestContext) {
  const active = await request.get(`/v1/sessions/active`);
  if (!active.ok()) {
    return;
  }
  const state = (await active.json()) as {
    session?: { session_id: string; status: string };
  } | null;
  if (state?.session?.status === "active") {
    await request.post(`/v1/sessions/${state.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

test("Decks surfaces help in the sidebar and deck actions menu", async ({
  page,
}) => {
  const sidebar = await openDecks(page);
  await expect(
    sidebar.getByRole("button", { name: "Help for Decks" }),
  ).toBeVisible();

  const row = sidebar.locator("[data-deck-row]").first();
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  const menu = page.getByRole("menu", { name: /^Actions for / });
  await expect(menu.getByRole("menuitem", { name: "Help" })).toBeVisible();
});

test("the decks sidebar exposes Study Mode and its action list", async ({
  page,
  request,
}) => {
  const sidebar = await openDecks(page);

  // Deck labels use the same typography as the action rows. The DECKS title is
  // no longer a clickable row; a virtual All decks row stands in for it.
  const actionStyle = await sidebar
    .getByTestId("decks-action-browser")
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        color: style.color,
      };
    });
  const deckStyle = await sidebar
    .locator("[data-deck-row] button[title]")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        color: style.color,
      };
    });
  expect(deckStyle).toEqual(actionStyle);
  const allRow = sidebar.getByTestId("deck-all");
  await expect(allRow).toBeVisible();
  await expect(allRow).not.toHaveAttribute("data-deck-row");
  await expect(allRow).toHaveAttribute("data-selected", "true");
  const header = sidebar.getByTestId("deck-table-header");
  await expect(header).toBeVisible();
  expect(await header.innerText()).not.toContain("Decks");
  // The row's count cells track the same visible columns as the header.
  await expect(allRow.locator("[data-count-cell]")).toHaveCount(
    (await header.locator("span").count()) - 1,
  );

  const mode = sidebar.getByTestId("study-mode-button");
  await expect(mode).toContainText("SRS optimized");
  await mode.click();
  await expect(sidebar.getByTestId("study-mode-menu")).toBeVisible();
  await expect(
    sidebar.getByRole("menuitemradio", { name: /SRS optimized/ }),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // Both the action-list button and the virtual row return the Overview to the
  // whole collection.
  const deckRow = sidebar.locator("[data-deck-row]").first();
  await deckRow.getByRole("button").first().click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading"),
  ).not.toHaveText("All Decks");
  await expect(allRow).not.toHaveAttribute("data-selected");
  await sidebar.getByTestId("decks-action-all").click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", {
      name: "All Decks",
    }),
  ).toBeVisible();
  await expect(allRow).toHaveAttribute("data-selected", "true");

  await deckRow.getByRole("button").first().click();
  await expect(allRow).not.toHaveAttribute("data-selected");
  await allRow.click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", {
      name: "All Decks",
    }),
  ).toBeVisible();
  await expect(allRow).toHaveAttribute("data-selected", "true");
  await expect(
    allRow.getByRole("button", { name: "All decks", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(deckRow).not.toHaveAttribute("data-selected");

  // The scope store resets on reload, so All decks is active again.
  await page.reload();
  await expect(
    page.getByTestId("contextual-sidebar").getByTestId("deck-all"),
  ).toHaveAttribute("data-selected", "true");

  // Browser focuses or opens one Browse panel.
  await sidebar.getByTestId("decks-action-browser").click();
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);
  await sidebar.getByTestId("decks-action-browser").click();
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);

  // Search opens and focuses the one Quick Search panel.
  await sidebar.getByTestId("decks-action-search").click();
  const quick = page.getByTestId("quick-search-panel");
  await expect(quick).toBeVisible();
  await expect(
    quick.getByRole("searchbox", { name: "Quick search", exact: true }),
  ).toBeFocused();
  await expect(page.getByTestId("quick-search-panel")).toHaveCount(1);
  await sidebar.getByTestId("decks-action-search").click();
  await expect(page.getByTestId("quick-search-panel")).toHaveCount(1);

  // The fourth action is a disabled placeholder.
  await expect(sidebar.getByTestId("decks-action-more")).toBeDisabled();

  // The Study Mode menu never changes queues; it is a stored preference.
  await request.get(`/v1/plans/latest`);
});

test("Study Mode enables Exam once a plan exists", async ({ page, request }) => {
  const latest = await request.get(`/v1/plans/latest`);
  const existing = (await latest.json()) as unknown | null;

  const sidebar = await openDecks(page);
  const mode = sidebar.getByTestId("study-mode-button");
  await mode.click();
  const exam = sidebar.getByTestId("study-mode-exam");
  if (existing === null) {
    await expect(exam).toBeDisabled();
    await expect(sidebar.getByTestId("study-mode-menu")).toContainText(
      "Set a study plan in Planner to enable",
    );

    const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
      deck_id: string;
    }>;
    const deck = decks[0]!;
    const create = await request.post(`/v1/plans`, {
      data: {
        target_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        target_timezone: "UTC",
        label: `Study mode plan ${Date.now()}`,
        scope: { deck_ids: [deck.deck_id], include_new_cards: true },
      },
    });
    expect(create.ok()).toBeTruthy();
    await mode.click();
    await mode.click();
    await expect(exam).toBeEnabled();
  } else {
    await expect(exam).toBeEnabled();
  }

  await exam.click();
  await expect(mode).toContainText("Exam optimized");
  await page.reload();
  const reloaded = page.getByTestId("contextual-sidebar");
  await expect(reloaded.getByTestId("study-mode-button")).toContainText(
    "Exam optimized",
  );
  await reloaded.getByTestId("study-mode-button").click();
  await reloaded.getByRole("menuitemradio", { name: /SRS optimized/ }).click();
  await expect(
    reloaded.getByTestId("study-mode-button"),
  ).toContainText("SRS optimized");
});

test("the sidebar sections collapse, resize, and remember their state", async ({
  page,
}) => {
  const sidebar = await openDecks(page);

  const pinned = sidebar.getByTestId("deck-section-pinned");
  const tags = sidebar.getByTestId("deck-section-tags");
  const today = sidebar.getByTestId("deck-section-today");
  await expect(pinned).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar.getByTestId("deck-section-decks")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(tags).toHaveAttribute("aria-expanded", "false");
  await expect(today).toHaveAttribute("aria-expanded", "false");

  await pinned.click();
  await expect(sidebar.getByRole("region", { name: "Pinned" })).toBeVisible();
  await pinned.click();
  await expect(sidebar.getByRole("region", { name: "Pinned" })).toHaveCount(0);

  await tags.click();
  await today.click();
  await expect(sidebar.getByRole("region", { name: "Tags" })).toBeVisible();
  await expect(sidebar.getByRole("region", { name: "Today" })).toBeVisible();

  const splitters = sidebar.locator("[data-splitter]");
  await expect(splitters).toHaveCount(2);
  const first = splitters.first();
  const before = Number(await first.getAttribute("aria-valuenow"));
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect
    .poll(async () => Number(await first.getAttribute("aria-valuenow")))
    .toBeGreaterThan(before);

  // The section header's deferred menu icon appears on hover and is inert.
  const deckHeader = sidebar.getByTestId("deck-section-decks");
  await deckHeader.hover();
  const menu = sidebar.getByTestId("deck-section-menu-decks");
  await expect(menu).toBeDisabled();
  await expect
    .poll(async () =>
      Number(
        await menu.evaluate((element) => getComputedStyle(element).opacity),
      ),
    )
    .toBeGreaterThan(0);

  // Expanded sections and their sizes survive a reload.
  await page.reload();
  const reloaded = page.getByTestId("contextual-sidebar");
  await expect(
    reloaded.getByTestId("deck-section-tags"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(
    reloaded.getByTestId("deck-section-today"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(reloaded.getByRole("region", { name: "Tags" })).toBeVisible();
  await expect(reloaded.getByRole("region", { name: "Today" })).toBeVisible();
});

test("deck sidebar sections drag into a new order and remember it", async ({
  page,
}) => {
  const sidebar = await openDecks(page);
  const sections = sidebar.locator("section[data-section]");
  const order = async () =>
    sections.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-section")),
    );
  expect(await order()).toEqual(["pinned", "decks", "tags", "today"]);

  const dragSection = async (
    from: string,
    to: string,
    position: "before" | "after",
  ) => {
    const source = sidebar.getByTestId(`deck-section-${from}`);
    const target = sidebar.locator(`section[data-section="${to}"]`);
    const box = (await target
      .locator("[data-section-header]")
      .boundingBox())!;
    const clientY = box.y + box.height * (position === "before" ? 0.25 : 0.75);
    await source.evaluate((node) => {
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
    await source.evaluate((node) => {
      node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    });
  };

  // Dropping on the upper half of a header places the section before it.
  await dragSection("today", "pinned", "before");
  await expect
    .poll(async () => order(), { timeout: 3000 })
    .toEqual(["today", "pinned", "decks", "tags"]);

  // Dragging a header is not a collapse click.
  await expect(
    sidebar.getByTestId("deck-section-today"),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    sidebar.getByTestId("deck-section-decks"),
  ).toHaveAttribute("aria-expanded", "true");
  await sidebar.getByTestId("deck-section-today").click();
  await expect(sidebar.getByRole("region", { name: "Today" })).toBeVisible();

  // Alt+↑/↓ moves the focused header; the ends are no-ops.
  await sidebar.getByTestId("deck-section-decks").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect
    .poll(async () => order(), { timeout: 3000 })
    .toEqual(["today", "decks", "pinned", "tags"]);
  await sidebar.getByTestId("deck-section-today").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(async () => order(), { timeout: 3000 }).toEqual([
    "today",
    "decks",
    "pinned",
    "tags",
  ]);

  // The order and the expanded Today body survive a reload.
  await page.reload();
  const reloaded = page.getByTestId("contextual-sidebar");
  await expect
    .poll(
      async () =>
        reloaded
          .locator("section[data-section]")
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute("data-section")),
          ),
      { timeout: 3000 },
    )
    .toEqual(["today", "decks", "pinned", "tags"]);
  await expect(reloaded.getByRole("region", { name: "Today" })).toBeVisible();
});

test("a tag opens a filtered summary and Study Now starts a filtered session", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
  }>;
  const deck = decks[0]!;
  const suffix = Date.now();
  const parentTag = `filter-${suffix}`;
  const childTag = `${parentTag}::child`;
  const notes = [
    { front: `Parent ${suffix}`, tags: [parentTag] },
    { front: `Child ${suffix}`, tags: [childTag] },
    { front: `Other ${suffix}`, tags: [`other-${suffix}`] },
  ];
  for (const note of notes) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front: note.front, back: "Answer" },
        tags: note.tags,
      },
    });
    expect(created.ok()).toBeTruthy();
  }
  await endActiveSession(request);

  const sidebar = await openDecks(page);
  await sidebar.getByTestId("deck-section-tags").click();
  const tagRegion = sidebar.getByRole("region", { name: "Tags" });
  await expect(tagRegion.locator(`[data-tag-path="${parentTag}"]`)).toBeVisible();
  await tagRegion.locator(`[data-tag-path="${parentTag}"]`).click();

  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: parentTag,
    }),
  ).toBeVisible();
  await expect(
    tagRegion.locator(`[data-tag-path="${parentTag}"]`),
  ).toHaveAttribute("aria-current", "true");
  // A query scope clears deck selection but is not the whole-collection row.
  await expect(sidebar.getByTestId("deck-all")).not.toHaveAttribute(
    "data-selected",
  );

  // All Decks clears the filtered scope and the tag highlight.
  await overview.getByRole("button", { name: "← All Decks" }).click();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: "All Decks",
    }),
  ).toBeVisible();
  await expect(
    tagRegion.locator(`[data-tag-path="${parentTag}"]`),
  ).not.toHaveAttribute("aria-current", "true");
  await expect(sidebar.getByTestId("deck-all")).toHaveAttribute(
    "data-selected",
    "true",
  );

  // Re-scope to the tag and review the filtered portion.
  await tagRegion.locator(`[data-tag-path="${parentTag}"]`).click();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: parentTag,
    }),
  ).toBeVisible();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await expect.poll(async () => {
    const active = await request.get(`/v1/sessions/active`);
    if (!active.ok()) {
      return null;
    }
    const state = (await active.json()) as {
      session?: { mode: string };
      items?: Array<{ content: { question: string } }>;
    } | null;
    return state?.session
      ? { mode: state.session.mode, questions: state.items?.map((item) => item.content.question) }
      : null;
  }).toEqual({
    mode: "filtered",
    questions: expect.arrayContaining([`Parent ${suffix}`, `Child ${suffix}`]),
  });
  await endActiveSession(request);

  // The tag row's context menu opens the full Browser on the tag.
  await tagRegion
    .locator(`[data-tag-path="${parentTag}"]`)
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in Browser" }).click();
  await expect(
    page.getByTestId("browse-panel").getByLabel("Search cards"),
  ).toHaveValue(`tag:${parentTag}`);
});

test("Today rows open a filtered summary and review", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const suffix = Date.now();
  const front = `Today card ${suffix}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: decks[0]!.deck_id,
      fields: { front, back: "Today answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  await endActiveSession(request);

  const sidebar = await openDecks(page);
  await sidebar.getByTestId("deck-section-today").click();
  const today = sidebar.getByRole("region", { name: "Today" });
  const added = today.locator('[data-today-query="added:1"]');
  const allDue = today.locator('[data-today-query^="prop:due<=0"]');
  await expect(today.getByRole("button").first()).toContainText("All due");
  await expect(allDue).toHaveAttribute("title", "Due today + overdue");

  const overview = page.getByTestId("overview-panel");
  await allDue.click();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: "Today: All due",
    }),
  ).toBeVisible();

  await added.click();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: "Today: Added",
    }),
  ).toBeVisible();
  await expect(added).toHaveAttribute("aria-current", "true");
  // A Today query is not the whole-collection row.
  await expect(sidebar.getByTestId("deck-all")).not.toHaveAttribute(
    "data-selected",
  );

  await overview.getByRole("button", { name: "Study Now" }).click();
  await expect
    .poll(async () => {
      const active = await request.get(`/v1/sessions/active`);
      if (!active.ok()) {
        return null;
      }
      const state = (await active.json()) as {
        session?: { mode: string };
        items?: Array<{ content: { question: string } }>;
      } | null;
      return state?.session
        ? {
            mode: state.session.mode,
            questions: state.items?.map((item) => item.content.question),
          }
        : null;
    })
    .toEqual({
      mode: "filtered",
      questions: expect.arrayContaining([front]),
    });
  await endActiveSession(request);

  // The Today row's context menu opens the full Browser on the bucket query.
  await added.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in Browser" }).click();
  await expect(
    page.getByTestId("browse-panel").getByLabel("Search cards"),
  ).toHaveValue("added:1");
});

test("deck and pinned row menus open the Browser on the deck", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const suffix = Date.now();
  const deckName = `DeckBrowser${suffix}`;
  const created = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  const deck = (await created.json()) as { deck_id: string };

  const sidebar = await openDecks(page);
  const row = sidebar.locator(`[data-deck-name="${deckName}"]`);
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  await expect(
    page.getByRole("menu", { name: `Actions for ${deckName}` }),
  ).toBeVisible();
  await page.getByRole("menuitem", { name: "Open in Browser" }).click();

  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  await expect(browse.getByLabel("Search cards")).toHaveValue(
    `deck:${deckName}`,
  );

  // Pin the same deck, then use the pinned row context menu.
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin deck" }).click();
  await sidebar.getByTestId("deck-section-pinned").click();
  const pinned = sidebar.locator(`[data-pinned-deck="${deck.deck_id}"]`);
  await expect(pinned).toBeVisible();
  await pinned.click({ button: "right" });
  await expect(
    page.getByRole("menu", { name: `Actions for ${deckName}` }),
  ).toBeVisible();
  await page.getByRole("menuitem", { name: "Open in Browser" }).click();
  await expect(browse.getByLabel("Search cards")).toHaveValue(
    `deck:${deckName}`,
  );

  // An accidental unpin can be undone (and redone) from the section menu.
  await pinned.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unpin deck" }).click();
  await expect(pinned).toHaveCount(0);
  await sidebar.getByTestId("deck-section-menu-pinned").click();
  await page.getByTestId("pinned-undo").click();
  await expect(pinned).toBeVisible();
  await sidebar.getByTestId("deck-section-menu-pinned").click();
  await page.getByTestId("pinned-redo").click();
  await expect(pinned).toHaveCount(0);
  await sidebar.getByTestId("deck-section-menu-pinned").click();
  await page.getByTestId("pinned-undo").click();
  await expect(pinned).toBeVisible();
});

test("the Decks sidebar collapses and expands every section from its menu", async ({
  page,
}) => {
  const sidebar = await openDecks(page);
  const ids = ["pinned", "decks", "tags", "today"] as const;
  const menu = page.getByRole("button", {
    name: "Deck options",
    exact: true,
  });

  await menu.click();
  await page.getByTestId("deck-menu-collapse-sections").click();
  for (const id of ids) {
    await expect(sidebar.getByTestId(`deck-section-${id}`)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  }

  await menu.click();
  await page.getByTestId("deck-menu-expand-sections").click();
  for (const id of ids) {
    await expect(sidebar.getByTestId(`deck-section-${id}`)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  }

  // A collapsed stack persists across reload, including the all-collapsed state.
  await menu.click();
  await page.getByTestId("deck-menu-collapse-sections").click();
  await page.reload();
  const reloaded = page.getByTestId("contextual-sidebar");
  await expect(reloaded).toBeVisible();
  for (const id of ids) {
    await expect(reloaded.getByTestId(`deck-section-${id}`)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  }

  await page
    .getByRole("button", { name: "Deck options", exact: true })
    .click();
  await page.getByTestId("deck-menu-expand-sections").click();
});

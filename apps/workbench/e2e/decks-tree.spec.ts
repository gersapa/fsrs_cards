import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { raiseDailyLimits } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


// The Browser editor open flag is a shared account setting; a previous spec may
// have left the pane open, which hides the Browse selection bar.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

// Specs share one temporary library and session state; a previous spec can
// leave an active set behind, which makes Study Now refuse silently.
async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
  if (active?.session?.status === "active") {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

test("the decks activity shows a collapsible deck tree", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parentName = `Tree parent ${suffix}`;
  const childName = `Tree child ${suffix}`;
  const parentResponse = await request.post(`/v1/decks`, {
    data: { name: parentName, preset_id: presetId },
  });
  expect(parentResponse.ok()).toBeTruthy();
  const parent = (await parentResponse.json()) as { deck_id: string };
  const childResponse = await request.post(`/v1/decks`, {
    data: { name: childName, preset_id: presetId, parent_id: parent.deck_id },
  });
  expect(childResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByTestId("deck-table-header")).toBeVisible();

  const parentButton = sidebar.getByRole("button", {
    name: parentName,
    exact: true,
  });
  await expect(parentButton).toBeVisible();
  const disclosure = sidebar.getByRole("button", {
    name: `Expand ${parentName}`,
  });
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar.getByText(childName)).toHaveCount(0);

  await disclosure.click();
  await expect(
    sidebar.getByRole("button", { name: `Collapse ${parentName}` }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(sidebar.getByText(childName)).toBeVisible();

  await sidebar
    .getByRole("button", { name: `Collapse ${parentName}` })
    .click();
  await expect(
    sidebar.getByRole("button", { name: `Expand ${parentName}` }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar.getByText(childName)).toHaveCount(0);
});

test("pinned decks live in a collapsible sidebar section", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const names = [0, 1, 2, 3].map((index) => `Pinned ${suffix} ${index}`);
  for (const name of names) {
    const response = await request.post(`/v1/decks`, {
      data: { name, preset_id: presetId },
    });
    expect(response.ok()).toBeTruthy();
  }

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const toggle = sidebar.getByTestId("deck-section-pinned");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  for (const name of names) {
    const row = sidebar.locator("[data-deck-row]").filter({
      has: page.getByRole("button", { name, exact: true }),
    });
    await row.click({ button: "right" });
    // The deck action menu is portaled out of the scrolling section body.
    await page.getByRole("menuitem", { name: "Pin deck" }).click();
  }

  // The section stays collapsed until its header is clicked.
  await expect(sidebar.locator("[data-pinned-deck]")).toHaveCount(0);
  await toggle.click();
  const pinned = sidebar.getByRole("region", { name: "Pinned" });
  await expect(pinned.locator("[data-pinned-deck]")).toHaveCount(4);
  await expect(pinned.locator("[data-pinned-deck]").first()).toContainText(
    names[0]!,
  );

  // The pinned table carries the same New/Learn/Due header as Decks.
  const pinnedHeader = pinned.getByTestId("deck-pinned-table-header");
  await expect(pinnedHeader.getByText("New", { exact: true })).toBeVisible();
  await expect(pinnedHeader.getByText("Learn", { exact: true })).toBeVisible();
  await expect(pinnedHeader.getByText("Due", { exact: true })).toBeVisible();

  // The expanded state survives a reload; the Decks activity is restored.
  await page.reload();
  const reloadedSidebar = page.getByTestId("contextual-sidebar");
  await expect(
    reloadedSidebar
      .getByRole("region", { name: "Pinned" })
      .locator("[data-pinned-deck]"),
  ).toHaveCount(4);

  // Collapsing hides the rows; expanding shows them again.
  await reloadedSidebar.getByTestId("deck-section-pinned").click();
  await expect(reloadedSidebar.locator("[data-pinned-deck]")).toHaveCount(0);
  await reloadedSidebar.getByTestId("deck-section-pinned").click();
  const reloadedPinned = reloadedSidebar.getByRole("region", {
    name: "Pinned",
  });
  await expect(reloadedPinned.locator("[data-pinned-deck]")).toHaveCount(4);
  const reloadedPinnedHeader = reloadedPinned.getByTestId(
    "deck-pinned-table-header",
  );
  await expect(
    reloadedPinnedHeader.getByText("New", { exact: true }),
  ).toBeVisible();

  // The pinned header follows the same width-driven column hiding as Decks.
  await page.getByTestId("sidebar-resizer").focus();
  await page.keyboard.press("Home");
  await expect(
    reloadedPinnedHeader.getByText("New", { exact: true }),
  ).toHaveCount(0);
  await expect(
    reloadedPinnedHeader.getByText("Learn", { exact: true }),
  ).toHaveCount(0);
  await expect(
    reloadedPinnedHeader.getByText("Due", { exact: true }),
  ).toHaveCount(0);
  await expect(reloadedPinned.locator("[data-pinned-deck]")).toHaveCount(4);

  // Unpinning from the pinned row leaves the rest in place.
  await reloadedPinned
    .getByRole("button", { name: `Unpin ${names[0]}` })
    .click();
  await expect(reloadedPinned.locator("[data-pinned-deck]")).toHaveCount(3);

  // The deck name's tooltip carries the full path.
  await expect(
    reloadedPinned.getByRole("button", { name: names[1], exact: true }),
  ).toHaveAttribute("title", names[1]!);
});

test("the deck table drops count columns as the sidebar narrows", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const header = sidebar.getByTestId("deck-table-header");
  await expect(header.getByText("New", { exact: true })).toBeVisible();
  await expect(header.getByText("Learn", { exact: true })).toBeVisible();
  await expect(header.getByText("Due", { exact: true })).toBeVisible();

  // Home jumps to the lowered minimum, where only deck names remain.
  await page.getByTestId("sidebar-resizer").focus();
  await page.keyboard.press("Home");
  await expect(header.getByText("New", { exact: true })).toHaveCount(0);
  await expect(header.getByText("Learn", { exact: true })).toHaveCount(0);
  await expect(header.getByText("Due", { exact: true })).toHaveCount(0);
  const minimum = await sidebar.boundingBox();
  expect(minimum!.width).toBeGreaterThanOrEqual(150);
  expect(minimum!.width).toBeLessThan(200);

  // 240px: Due fits; New and Learn stay hidden.
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(header.getByText("Due", { exact: true })).toBeVisible();
  await expect(header.getByText("New", { exact: true })).toHaveCount(0);
  await expect(header.getByText("Learn", { exact: true })).toHaveCount(0);

  // 288px: New returns, Learn stays hidden.
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(header.getByText("Due", { exact: true })).toBeVisible();
  await expect(header.getByText("New", { exact: true })).toBeVisible();
  await expect(header.getByText("Learn", { exact: true })).toHaveCount(0);

  // 320px: Learn returns.
  for (let step = 0; step < 2; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(header.getByText("Learn", { exact: true })).toBeVisible();
});

test("deck expansion survives activity changes and reloads", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = decks[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const parentName = `Expansion parent ${suffix}`;
  const childName = `Expansion child ${suffix}`;
  const parent = (await (
    await request.post(`/v1/decks`, {
      data: { name: parentName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };
  await request.post(`/v1/decks`, {
    data: { name: childName, preset_id: presetId, parent_id: parent.deck_id },
  });

  await page.goto("/");
  const sidebar = page.getByTestId("contextual-sidebar");
  const decksButton = page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" });
  const openDecks = async () => {
    await decksButton.click();
    if (!(await sidebar.isVisible())) {
      await decksButton.click();
    }
    await expect(sidebar).toBeVisible();
  };

  await openDecks();
  await sidebar
    .getByRole("button", { name: `Expand ${parentName}` })
    .click();
  await expect(sidebar.getByText(childName, { exact: true })).toBeVisible();

  // Switching activity and back keeps the subdeck open.
  await page.getByTestId("activity-bar").getByRole("button", { name: "Browse" }).click();
  await openDecks();
  await expect(sidebar.getByText(childName, { exact: true })).toBeVisible();

  // Collapsing is remembered too.
  await sidebar
    .getByRole("button", { name: `Collapse ${parentName}` })
    .click();
  await page.getByTestId("activity-bar").getByRole("button", { name: "Browse" }).click();
  await openDecks();
  await expect(sidebar.getByText(childName, { exact: true })).toHaveCount(0);

  // The open state also survives a full reload.
  await sidebar
    .getByRole("button", { name: `Expand ${parentName}` })
    .click();
  await expect(sidebar.getByText(childName, { exact: true })).toBeVisible();
  await page.reload();
  await openDecks();
  await expect(
    page
      .getByTestId("contextual-sidebar")
      .getByText(childName, { exact: true }),
  ).toBeVisible();
});

test("the new deck input creates a subdeck path", async ({ page }) => {
  const suffix = Date.now();
  const root = `Path ${suffix}`;
  const fullPath = `${root}::Step1::Cardiology`;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "New deck" }).click();
  const newDeck = notes.getByRole("dialog", { name: "New deck" });
  await newDeck.getByLabel("New deck name").fill(fullPath);
  await newDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(notes.getByLabel("Note deck")).toContainText(fullPath);

  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const rootButton = sidebar.getByRole("button", { name: root, exact: true });
  await expect(rootButton).toBeVisible();
  await sidebar.getByRole("button", { name: `Expand ${root}` }).click();
  const stepButton = sidebar.getByRole("button", { name: "Step1", exact: true });
  await expect(stepButton).toBeVisible();
  await sidebar.getByRole("button", { name: "Expand Step1" }).click();
  await expect(sidebar.getByText("Cardiology")).toBeVisible();
});

test("decks can be dragged into and out of another deck", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parentName = `Drag parent ${suffix}`;
  const childName = `Drag child ${suffix}`;
  const parentResponse = await request.post(`/v1/decks`, {
    data: { name: parentName, preset_id: presetId },
  });
  expect(parentResponse.ok()).toBeTruthy();
  const childResponse = await request.post(`/v1/decks`, {
    data: { name: childName, preset_id: presetId },
  });
  expect(childResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const childRow = sidebar.getByText(childName, { exact: true });
  const parentRow = sidebar.getByText(parentName, { exact: true });
  await expect(childRow).toBeVisible();
  await expect(parentRow).toBeVisible();
  await expect(page.getByTestId("deck-root-drop")).toHaveCount(0);

  await page.getByRole("button", { name: "Deck options" }).click();
  await page
    .getByRole("menuitemcheckbox", { name: /Organize decks/ })
    .click();
  await expect(page.getByTestId("deck-root-drop")).toBeVisible();

  const rowFor = (name: string) =>
    sidebar.locator("[data-deck-row]").filter({
      has: page.getByRole("button", { name, exact: true }),
    });
  // Dispatch HTML5 drag events directly: with a large shared E2E library the
  // source and the top-level drop zone cannot always be on screen together.
  const dragDeck = async (source: Locator, target: Locator) => {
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
  };

  await dragDeck(childRow, rowFor(parentName));
  await expect(
    sidebar.getByRole("button", { name: `Collapse ${parentName}` }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(sidebar.getByText(childName, { exact: true })).toBeVisible();

  await dragDeck(
    sidebar.getByText(childName, { exact: true }),
    page.getByTestId("deck-root-drop"),
  );
  const movedChild = sidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: childName, exact: true }),
  });
  await expect(movedChild).toHaveAttribute("data-deck-depth", "0");
  await expect(
    sidebar.getByRole("button", { name: parentName, exact: true }),
  ).toBeVisible();
  await expect(sidebar.getByText(childName, { exact: true })).toBeVisible();
});

test("shift-click selects a deck range and drag moves the block", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parent = (await (
    await request.post(`/v1/decks`, {
      data: { name: `Block parent ${suffix}`, preset_id: presetId },
    })
  ).json()) as { deck_id: string; name: string };
  const names = [
    `Block A ${suffix}`,
    `Block B ${suffix}`,
    `Block C ${suffix}`,
  ];
  const created: Array<{ deck_id: string; name: string }> = [];
  for (const name of names) {
    created.push(
      (await (
        await request.post(`/v1/decks`, {
          data: { name, preset_id: presetId },
        })
      ).json()) as { deck_id: string; name: string },
    );
  }
  const [a, b, c] = created as [
    { deck_id: string; name: string },
    { deck_id: string; name: string },
    { deck_id: string; name: string },
  ];

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Organize decks/ }).click();

  await sidebar.getByRole("button", { name: a.name, exact: true }).click();
  await sidebar
    .getByRole("button", { name: c.name, exact: true })
    .click({ modifiers: ["Shift"] });

  for (const deck of created) {
    await expect(
      sidebar.locator(`[data-deck-row="${deck.deck_id}"]`),
    ).toHaveAttribute("data-selected", "true");
  }

  await sidebar
    .locator(`[data-deck-row="${a.deck_id}"]`)
    .dragTo(sidebar.locator(`[data-deck-row="${parent.deck_id}"]`));

  await expect
    .poll(async () => {
      const list = (await (
        await request.get(`/v1/decks`)
      ).json()) as Array<{ deck_id: string; parent_id: string | null }>;
      const byId = new Map(list.map((deck) => [deck.deck_id, deck]));
      return created.map((deck) => byId.get(deck.deck_id)?.parent_id);
    })
    .toEqual([parent.deck_id, parent.deck_id, parent.deck_id]);

  // The moved block is expanded under the target deck and stays visible.
  const childRows = sidebar.locator(
    `[data-deck-row="${a.deck_id}"], [data-deck-row="${b.deck_id}"], [data-deck-row="${c.deck_id}"]`,
  );
  await expect(childRows).toHaveCount(3);
  await expect
    .poll(async () =>
      childRows.evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("data-deck-depth")),
      ),
    )
    .toEqual(["1", "1", "1"]);
});

test("modifier clicks only multi-select inside organize mode", async ({
  page,
  request,
}) => {
  const deckList = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const first = (await (
    await request.post(`/v1/decks`, {
      data: { name: `Select A ${suffix}`, preset_id: presetId },
    })
  ).json()) as { deck_id: string; name: string };
  const second = (await (
    await request.post(`/v1/decks`, {
      data: { name: `Select B ${suffix}`, preset_id: presetId },
    })
  ).json()) as { deck_id: string; name: string };

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const firstRow = sidebar.locator(`[data-deck-row="${first.deck_id}"]`);
  const secondRow = sidebar.locator(`[data-deck-row="${second.deck_id}"]`);

  // OFF: modifier clicks scope the Overview and never build a selection.
  await expect(firstRow).not.toHaveAttribute("draggable", "true");
  await sidebar
    .getByRole("button", { name: first.name, exact: true })
    .click({ modifiers: ["Shift"] });
  await sidebar
    .getByRole("button", { name: second.name, exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(firstRow).not.toHaveAttribute("data-selected", "true");
  await expect(secondRow).toHaveAttribute("data-selected", "true");
  const overviewHeading = page
    .getByTestId("overview-summary")
    .getByRole("heading", { name: second.name });
  await expect(overviewHeading).toBeVisible();

  // Entering organize clears the prior highlight but keeps the Overview scope.
  await page.getByRole("button", { name: "Deck options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Organize decks/ }).click();
  await expect(secondRow).not.toHaveAttribute("data-selected", "true");
  await expect(overviewHeading).toBeVisible();
  await expect(firstRow).toHaveAttribute("draggable", "true");

  // Shift builds a range and Ctrl toggles one row without changing Overview.
  await sidebar
    .getByRole("button", { name: first.name, exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(firstRow).toHaveAttribute("data-selected", "true");
  await expect(secondRow).not.toHaveAttribute("data-selected", "true");
  await sidebar
    .getByRole("button", { name: second.name, exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(firstRow).toHaveAttribute("data-selected", "true");
  await expect(secondRow).toHaveAttribute("data-selected", "true");
  await sidebar
    .getByRole("button", { name: first.name, exact: true })
    .click({ modifiers: ["Control"] });
  await expect(firstRow).not.toHaveAttribute("data-selected", "true");
  await expect(secondRow).toHaveAttribute("data-selected", "true");
  await expect(overviewHeading).toBeVisible();
});

test("organize mode drag and undo restore a deck", async ({
  page,
  request,
}) => {
  const deckList = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const parentName = `Grab parent ${suffix}`;
  const childName = `Grab child ${suffix}`;
  const parent = (await (
    await request.post(`/v1/decks`, {
      data: { name: parentName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };
  const child = (await (
    await request.post(`/v1/decks`, {
      data: { name: childName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Organize decks/ }).click();
  await expect(page.getByTestId("deck-root-drop")).toBeVisible();
  await expect(sidebar.getByTestId("deck-undo")).toBeDisabled();
  await sidebar.getByRole("button", { name: childName, exact: true }).click();
  await expect(
    sidebar.locator(`[data-deck-row="${child.deck_id}"]`),
  ).toHaveAttribute("data-selected", "true");

  await sidebar
    .locator(`[data-deck-row="${child.deck_id}"]`)
    .dragTo(sidebar.locator(`[data-deck-row="${parent.deck_id}"]`));

  const parentOf = async () => {
    const list = (await (await request.get(`/v1/decks`)).json()) as Array<{
      deck_id: string;
      parent_id: string | null;
    }>;
    return list.find((deck) => deck.deck_id === child.deck_id)?.parent_id;
  };
  await expect.poll(parentOf).toBe(parent.deck_id);

  const undo = sidebar.getByTestId("deck-undo");
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(parentOf).toBeNull();
  await expect(undo).toBeDisabled();
});

test("decks can be reordered between siblings in organize mode", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const names = [
    `Order A ${suffix}`,
    `Order B ${suffix}`,
    `Order C ${suffix}`,
  ];
  const created: Array<{ deck_id: string }> = [];
  for (const name of names) {
    const response = await request.post(`/v1/decks`, {
      data: { name, preset_id: presetId },
    });
    expect(response.ok()).toBeTruthy();
    created.push((await response.json()) as { deck_id: string });
  }
  const bId = created[1]?.deck_id;
  expect(bId).toBeTruthy();
  const [aName, bName, cName] = names as [string, string, string];

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await page
    .getByRole("menuitemcheckbox", { name: /Organize decks/ })
    .click();

  await sidebar
    .getByText(cName, { exact: true })
    .dragTo(page.getByTestId(`deck-insert-before-${bId}`));

  await expect
    .poll(
      async () => {
        const order = await sidebar
          .locator("[data-deck-row]")
          .evaluateAll((elements) =>
            elements.map((element) => element.getAttribute("data-deck-name")),
          );
        const aIndex = order.indexOf(aName);
        const bIndex = order.indexOf(bName);
        const cIndex = order.indexOf(cName);
        return (
          aIndex >= 0 &&
          bIndex >= 0 &&
          cIndex >= 0 &&
          cIndex > aIndex &&
          cIndex < bIndex
        );
      },
      { timeout: 10_000 },
    )
    .toBe(true);
});


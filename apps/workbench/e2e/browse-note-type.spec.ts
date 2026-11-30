import { expect, test, type APIRequestContext } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

async function createType(
  request: APIRequestContext,
  label: string,
): Promise<{ key: string; name: string }> {
  const name = `${label} ${Date.now()}`;
  const response = await request.post("/v1/note-types", {
    data: { name, clone_from: "basic" },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { key: string; name: string };
}

test("the Browser changes the note type of every selected note", async ({
  page,
  request,
}) => {
  const source = await createType(request, "Browse source type");
  const target = await createType(request, "Browse target type");
  const stamp = Date.now();
  const tag = `type-change-${stamp}`;
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>;
  for (const label of ["one", "two"]) {
    const created = await request.post("/v1/notes", {
      data: {
        note_type: source.key,
        deck_id: decks[0]!.deck_id,
        fields: { front: `${label} ${stamp}`, back: "Answer" },
        tags: [tag],
      },
    });
    expect(created.ok()).toBeTruthy();
  }

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(2);

  await browse.getByRole("button", { name: /^Select all/ }).click();
  await browse.locator("tbody tr").first().click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Card actions" });
  await menu.getByRole("menuitem", { name: "Change Note Type…" }).click();

  const dialog = page.getByRole("dialog", { name: "Change note type" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/2 selected notes/)).toBeVisible();
  await dialog.getByLabel("Target note type").selectOption(target.key);
  await dialog
    .getByRole("button", { name: "Change note type", exact: true })
    .click();

  await expect(
    page.getByText(`Note type changed to ${target.name} on 2 notes.`),
  ).toBeVisible();

  // The rows and the Note Types sidebar counts both follow the change.
  const pageData = (await (
    await request.get(
      `/v1/browser/cards?query=${encodeURIComponent(`tag:${tag}`)}`,
    )
  ).json()) as { items: Array<{ note_type: string }> };
  expect(pageData.items).toHaveLength(2);
  expect(pageData.items.every((row) => row.note_type === target.key)).toBe(true);
  await expect(
    browse.getByRole("button", { name: `${target.name} (2)` }),
  ).toBeVisible();
});

test("the row menu keeps a whole-match selection for bulk actions", async ({
  page,
  request,
}) => {
  const source = await createType(request, "Browse match source");
  const target = await createType(request, "Browse match target");
  const stamp = Date.now();
  const tag = `match-type-${stamp}`;
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>;
  for (let index = 0; index < 51; index += 1) {
    const created = await request.post("/v1/notes", {
      data: {
        note_type: source.key,
        deck_id: decks[0]!.deck_id,
        fields: { front: `match ${stamp} ${index}`, back: "Answer" },
        tags: [tag],
      },
    });
    expect(created.ok()).toBeTruthy();
  }

  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 50 }),
    );
  });
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await browse.getByLabel("Search cards").fill(`tag:${tag}`);
  await browse.getByLabel("Search cards").press("Enter");
  await expect(browse).toContainText("1–50 of 51");
  await expect(browse.locator("table")).toHaveAttribute("aria-rowcount", "51");

  await browse.getByTestId("browse-select-matching").click();
  await expect(browse.getByTestId("browse-selection-count")).toHaveText(
    "All 51 matching cards selected",
  );

  await browse
    .locator("tbody tr[data-card-id]")
    .first()
    .click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Card actions" });
  // The row menu now reflects the whole match selection, not the clicked row.
  await expect(menu.getByText("51 cards · 51 notes")).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Change Note Type…" }),
  ).toBeEnabled();
  await expect(menu.getByRole("menuitem", { name: "Suspend", exact: true })).toBeEnabled();
  await expect(
    menu.getByRole("menuitem", { name: "Reset cards…" }),
  ).toBeEnabled();
  // New cards cannot be rescheduled, but the whole selection is still exposed.
  await expect(
    menu.getByRole("menuitem", { name: "Reschedule…" }),
  ).toBeDisabled();
  await expect(
    menu.getByRole("menuitem", { name: "Card info" }),
  ).toBeDisabled();

  await menu.getByRole("menuitem", { name: "Change Note Type…" }).click();
  const dialog = page.getByRole("dialog", { name: "Change note type" });
  await expect(dialog.getByText(/Converts 51 selected notes/)).toBeVisible();
  await dialog.getByLabel("Target note type").selectOption(target.key);
  await dialog
    .getByRole("button", { name: "Change note type", exact: true })
    .click();
  await expect(
    page.getByText(`Note type changed to ${target.name} on 51 notes.`),
  ).toBeVisible({ timeout: 30_000 });

  const pageData = (await (
    await request.get(
      `/v1/browser/cards?query=${encodeURIComponent(`tag:${tag}`)}&limit=100`,
    )
  ).json()) as { items: Array<{ note_type: string }> };
  expect(pageData.items).toHaveLength(51);
  expect(pageData.items.every((row) => row.note_type === target.key)).toBe(true);
});

test("the Browse Note Types section follows a rename in the Note Types panel", async ({
  page,
  request,
}) => {
  const type = await createType(request, "Browse rename source");
  const stamp = Date.now();
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>;
  const created = await request.post("/v1/notes", {
    data: {
      note_type: type.key,
      deck_id: decks[0]!.deck_id,
      fields: { front: `rename ${stamp}`, back: "Answer" },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(
    browse.getByRole("button", { name: `${type.name} (1)` }),
  ).toBeVisible({ timeout: 15_000 });

  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await panel.getByRole("button", { name: new RegExp(type.name) }).click();
  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Rename…" }).click();
  const rename = panel.getByRole("dialog", { name: "Rename note type" });
  const renamed = `${type.name} renamed`;
  await rename.getByRole("textbox", { name: "Note type name" }).fill(renamed);
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: new RegExp(renamed) }),
  ).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Previous pane" }).click();
  await expect(
    browse.getByRole("button", { name: `${renamed} (1)` }),
  ).toBeVisible({ timeout: 15_000 });
});

test("the Browser refuses a note type change that the target forbids", async ({
  page,
  request,
}) => {
  const source = await createType(request, "Browse blocked source");
  const stamp = Date.now();
  const tag = `type-blocked-${stamp}`;
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>;
  const created = await request.post("/v1/notes", {
    data: {
      note_type: source.key,
      deck_id: decks[0]!.deck_id,
      fields: { front: `blocked ${stamp}`, back: "Answer" },
      tags: [tag],
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await browse.getByLabel("Search cards").fill(`tag:${tag}`);
  await browse.getByLabel("Search cards").press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(1);

  await browse.locator("tbody tr").first().click({ button: "right" });
  await page
    .getByRole("menu", { name: "Card actions" })
    .getByRole("menuitem", { name: "Change Note Type…" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Change note type" });
  await dialog.getByLabel("Target note type").selectOption("image_occlusion");
  await expect(
    dialog.getByText(/Image Occlusion notes cannot change note type/),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Change note type", exact: true }),
  ).toBeDisabled();
});

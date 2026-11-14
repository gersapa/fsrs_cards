import { expect, test } from "./fixtures/test";

const FIXTURE_DIR = "e2e/fixtures/uworld-sample-set";
const MANIFEST = `${FIXTURE_DIR}/uworld-sample-set.fszc-set.json`;
const PARTS = ["fs01.fszc", "fs02.fszc", "fs03.fszc"].map(
  (name) => `${FIXTURE_DIR}/${name}`,
);

async function openSpecialized(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Import / export" })
    .click();
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();
  await transfer.getByTestId("transfer-mode-specialized").click();
  const specialized = transfer.getByTestId("fszc-specialized");
  await expect(specialized).toBeVisible();
  return { transfer, specialized };
}

test("a split .fszc set previews and imports as one group", async ({
  page,
  request,
}) => {
  const noteType = await request.post(`/v1/note-types`, {
    data: {
      name: `Uworld set ${Date.now()}`,
      clone_from: "multiple_choice",
    },
  });
  expect(noteType.ok()).toBeTruthy();
  const noteTypeKey = ((await noteType.json()) as { key: string }).key;
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `UWorld set ${Date.now()}`;
  const deck = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deck.ok()).toBeTruthy();

  const { transfer, specialized } = await openSpecialized(page);
  await specialized
    .getByTestId("fszc-file-input")
    .setInputFiles([MANIFEST, ...PARTS]);

  await expect(transfer.getByTestId("fszc-selection-mode")).toContainText(
    "Set of 3 parts",
  );
  await expect(transfer.getByTestId("fszc-set-summary")).toContainText(
    "3 parts",
  );
  await expect(transfer.getByTestId("fszc-set-summary")).toContainText(
    "3 records",
  );
  await expect(transfer.getByTestId("fszc-set-parts")).toContainText(
    "fs01.fszc",
  );
  await expect(transfer.getByTestId("fszc-preview")).toContainText("3 records");

  await specialized
    .getByTestId("fszc-note-type-select")
    .selectOption(noteTypeKey);
  await specialized
    .getByTestId("fszc-deck-select")
    .selectOption({ label: deckName });
  await specialized.getByTestId("fszc-import").click();
  await expect(transfer.getByTestId("fszc-report")).toContainText("3 added");
  await expect(transfer.getByTestId("fszc-report")).toContainText(
    "Media: 2 added, 1 reused",
  );
  const progress = transfer.getByTestId("fszc-progress");
  await expect(progress).toContainText("3 / 3 records");
  await expect(progress).toContainText("100%");
  await expect(progress).toContainText("Part 3 of 3");
  await expect(progress.getByRole("progressbar")).toHaveAttribute(
    "aria-valuemax",
    "3",
  );

  const notes = (await (await request.get(`/v1/notes`)).json()) as {
    items: Array<{
      guid: string;
      fields: Record<string, string>;
      tags: string[];
    }>;
  };
  for (const sourceId of ["set-1", "set-2", "set-3"]) {
    const imported = notes.items.find(
      (note) => note.guid === `uworld:${sourceId}`,
    );
    expect(imported).toBeTruthy();
    expect(imported?.fields.front).toContain("media:");
    expect(imported?.fields.front).not.toContain("asset:");
    expect(imported?.tags).toContain("uworld::biochemistry");
  }
});

test("a missing set part blocks the import", async ({ page }) => {
  const { transfer, specialized } = await openSpecialized(page);
  await specialized
    .getByTestId("fszc-file-input")
    .setInputFiles([MANIFEST, PARTS[0] as string]);

  await expect(transfer.getByTestId("fszc-set-errors")).toContainText(
    "Missing set part",
  );
  await expect(specialized.getByTestId("fszc-import")).toBeDisabled();
});

import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

test("specialized .fszc import adds a UWorld note and its image", async ({
  page,
  request,
}) => {
  const noteType = await request.post(`${API}/v1/note-types`, {
    data: { name: "Uworld tests", clone_from: "multiple_choice" },
  });
  expect(noteType.ok()).toBeTruthy();
  const noteTypeKey = ((await noteType.json()) as { key: string }).key;

  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `UWorld ${Date.now()}`;
  const deck = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deck.ok()).toBeTruthy();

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

  await specialized
    .getByTestId("fszc-file-input")
    .setInputFiles("e2e/fixtures/uworld-sample.fszc");
  await expect(transfer.getByTestId("fszc-preview")).toContainText(
    "Which enzyme is deficient?",
  );
  await expect(transfer.getByTestId("fszc-preview")).toContainText("1 record");

  await specialized
    .getByTestId("fszc-note-type-select")
    .selectOption(noteTypeKey);
  await specialized
    .getByTestId("fszc-deck-select")
    .selectOption({ label: deckName });
  await specialized.getByTestId("fszc-import").click();
  await expect(transfer.getByTestId("fszc-report")).toContainText("1 added");
  await expect(transfer.getByTestId("fszc-report")).toContainText(
    "Media: 1 added",
  );

  const notes = (await (await request.get(`${API}/v1/notes`)).json()) as {
    items: Array<{
      guid: string;
      fields: Record<string, string>;
      tags: string[];
    }>;
  };
  const imported = notes.items.find((note) => note.guid === "uworld:uw-1");
  expect(imported).toBeTruthy();
  expect(imported?.fields.front).toContain("media:");
  expect(imported?.fields.front).not.toContain("asset:");
  expect(imported?.tags).toContain("uworld::biochemistry");
  const media = (await (await request.get(`${API}/v1/media`)).json()) as {
    items: Array<{ media_id: string }>;
  };
  // Other specs share this library, so assert that the imported reference
  // resolves to a media row rather than that the library holds a single image.
  const mediaId = imported?.fields.front?.match(/media:([0-9a-f-]+)/)?.[1];
  expect(mediaId).toBeTruthy();
  expect(media.items.some((item) => item.media_id === mediaId)).toBe(true);

  // Re-importing the same container is an update, not a duplicate.
  await specialized.getByTestId("fszc-import").click();
  await expect(transfer.getByTestId("fszc-report")).toContainText(
    "1 unchanged",
  );
});

test("a malformed .fszc shows an error before anything is written", async ({
  page,
}) => {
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

  await transfer.getByTestId("fszc-file-input").setInputFiles({
    name: "broken.fszc",
    mimeType: "application/zip",
    buffer: Buffer.from("not a zip"),
  });
  await expect(transfer.getByRole("alert")).toContainText(
    "not a valid FSZC ZIP container",
  );
  await expect(transfer.getByTestId("fszc-preview")).toHaveCount(0);
});

import { expect, test, type APIRequestContext } from "./fixtures/test";


const QBANK_FIELDS = [
  "front",
  "stem_media",
  "choice_1",
  "choice_2",
  "choice_3",
  "choice_4",
  "choice_5",
  "choice_6",
  "correct",
  "explanation",
  "explanation_media",
  "user_notes",
  "agent_notes",
  "source",
  "question_id",
  "choice_7",
  "choice_8",
  "choice_9",
  "choice_10",
  "choice_11",
  "choice_12",
];

async function createQbankType(
  request: APIRequestContext,
): Promise<string> {
  const created = await request.post(`/v1/note-types`, {
    data: { name: "Uworld Qbank", clone_from: "multiple_choice" },
  });
  expect(created.ok()).toBeTruthy();
  const body = (await created.json()) as {
    note_type_id: string;
    key: string;
    fields: Array<{ name: string }>;
  };
  const existing = new Set(body.fields.map((field) => field.name));
  const updated = await request.put(
    `/v1/note-types/${body.note_type_id}/fields`,
    {
      data: {
        fields: QBANK_FIELDS.map((name) =>
          existing.has(name) ? { name, original_name: name } : { name },
        ),
        sort_field_index: 0,
      },
    },
  );
  expect(updated.ok()).toBeTruthy();
  return body.key;
}

test("specialized .fszc import adds a UWorld Qbank note, media, and source", async ({
  page,
  request,
}) => {
  const noteTypeKey = await createQbankType(request);

  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `UWorld ${Date.now()}`;
  const deck = await request.post(`/v1/decks`, {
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

  await transfer
    .getByTestId("import-file-input")
    .setInputFiles("e2e/fixtures/uworld-sample.fszc");
  await expect(transfer.getByTestId("preflight-format")).toContainText(
    "UWorld container",
  );
  await expect(transfer.getByTestId("preflight-samples")).toContainText(
    "Which enzyme is deficient",
  );
  await expect(transfer.getByTestId("import-preflight")).toContainText(
    "1 record",
  );

  await transfer
    .getByTestId("uworld-note-type-mode")
    .selectOption("existing");
  await transfer
    .getByTestId("uworld-note-type")
    .selectOption(noteTypeKey);
  await expect(transfer.getByTestId("uworld-source")).toHaveValue(
    "UWorld Step 1",
  );
  await transfer.getByTestId("import-uworld-deck-path").fill(deckName);
  await transfer.getByTestId("import-button").click();
  await expect(transfer.getByTestId("import-report")).toContainText("1 added");
  await expect(transfer.getByTestId("import-media-summary")).toContainText(
    "Media: 1 added",
  );
  await expect(transfer.getByTestId("import-source-summary")).toContainText(
    "Source: 1 filled",
  );
  const progress = transfer.getByTestId("fsz-progress");
  await expect(progress).toBeVisible();
  await expect(progress).toContainText("1 / 1 records");
  await expect(progress).toContainText("100%");
  await expect(
    progress.getByRole("progressbar"),
  ).toHaveAttribute("aria-valuemax", "1");

  const notes = (await (await request.get(`/v1/notes`)).json()) as {
    items: Array<{
      guid: string;
      fields: Record<string, string>;
      tags: string[];
    }>;
  };
  const imported = notes.items.find(
    (note) => note.guid === "0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33",
  );
  expect(imported).toBeTruthy();
  expect(imported?.fields.source).toBe("UWorld Step 1");
  expect(imported?.fields.question_id).toBe("12345");
  expect(imported?.fields.stem_media).toContain("media:");
  expect(imported?.fields.stem_media).not.toContain("asset:");
  expect(imported?.fields.explanation_media).toContain("media:");
  expect(imported?.tags).toContain(
    "uworld::step1::biochemistry::metabolism::glycogen-storage-diseases::von-gierke",
  );

  const stemMediaId = imported?.fields.stem_media?.match(
    /media:([0-9a-f-]+)/,
  )?.[1];
  const explanationMediaId = imported?.fields.explanation_media?.match(
    /media:([0-9a-f-]+)/,
  )?.[1];
  expect(stemMediaId).toBeTruthy();
  expect(explanationMediaId).toBe(stemMediaId);
  const media = (await (await request.get(`/v1/media`)).json()) as {
    items: Array<{ media_id: string }>;
  };
  expect(media.items.some((item) => item.media_id === stemMediaId)).toBe(true);

  // Re-importing the same container is an update, not a duplicate.
  await transfer.getByTestId("import-button").click();
  await expect(transfer.getByTestId("import-report")).toContainText(
    /1 (unchanged|updated)/,
  );
});

test("a mismatched .fszc warns and requires confirmation", async ({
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

  await transfer.getByTestId("import-file-input").setInputFiles({
    name: "broken.fszc",
    mimeType: "application/zip",
    buffer: Buffer.from("not a zip"),
  });
  await expect(transfer.getByTestId("preflight-mismatch")).toContainText(
    "does not match",
  );
  await expect(transfer.getByTestId("import-button")).toBeDisabled();
  await transfer.getByTestId("import-mismatch-confirm").click();
  await expect(transfer.getByTestId("import-button")).toBeEnabled();
});

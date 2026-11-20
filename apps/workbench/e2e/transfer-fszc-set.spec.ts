import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { expect, test } from "./fixtures/test";

const FIXTURE_DIR = "e2e/fixtures/uworld-sample-set";
const PARTS = [
  "uworld-sample-set.part01.fszc",
  "uworld-sample-set.part02.fszc",
  "uworld-sample-set.part03.fszc",
].map((name) => `${FIXTURE_DIR}/${name}`);

interface BrowserFixture {
  name: string;
  base64: string;
}

function browserParts(names: string[]): BrowserFixture[] {
  return names.map((path) => ({
    name: basename(path),
    base64: readFileSync(path).toString("base64"),
  }));
}

async function installDirectoryPicker(
  page: import("@playwright/test").Page,
  parts: BrowserFixture[],
) {
  await page.addInitScript((files: BrowserFixture[]) => {
    const target = window as unknown as {
      showDirectoryPicker?: () => Promise<unknown>;
    };
    target.showDirectoryPicker = async () => ({
      values: async function* () {
        for (const file of files) {
          const binary = atob(file.base64);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index);
          }
          yield {
            getFile: async () =>
              new File([bytes], file.name, { type: "application/zip" }),
          };
        }
      },
    });
  }, parts);
}

async function openImport(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Import / export" })
    .click();
  const transfer = page.getByTestId("transfer-panel");
  await expect(transfer).toBeVisible();
  return transfer;
}

test("a split .fszc set previews and imports as one group", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `UWorld set ${Date.now()}`;
  const deck = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deck.ok()).toBeTruthy();

  await installDirectoryPicker(
    page,
    browserParts([PARTS[1]!, PARTS[2]!]),
  );
  const transfer = await openImport(page);
  await transfer.getByTestId("import-file-input").setInputFiles(PARTS[0]!);

  await expect(transfer.getByTestId("preflight-set")).toContainText("3 parts");
  await expect(transfer.getByTestId("preflight-set")).toContainText(
    "part 1 of 3",
  );
  await expect(transfer.getByTestId("preflight-samples")).toContainText(
    "Shared image one",
  );

  await transfer.getByTestId("import-deck").selectOption({ label: deckName });
  await transfer.getByTestId("import-button").click();
  await expect(transfer.getByTestId("import-report")).toContainText("3 added");
  await expect(transfer.getByTestId("import-media-summary")).toContainText(
    "Media:",
  );
  await expect(transfer.getByTestId("set-staging")).toContainText(
    "All 3 parts staged",
  );

  const notes = (await (await request.get(`/v1/notes`)).json()) as {
    items: Array<{
      guid: string;
      fields: Record<string, string>;
      tags: string[];
    }>;
  };
  for (const questionId of ["set-1", "set-2", "set-3"]) {
    const imported = notes.items.find(
      (note) => note.fields.question_id === questionId,
    );
    expect(imported).toBeTruthy();
    expect(imported?.fields.front).toContain("media:");
    expect(imported?.fields.front).not.toContain("asset:");
    expect(imported?.tags).toContain("uworld::biochemistry");
  }
});

test("a missing set part cancels the import without writing", async ({
  page,
}) => {
  await installDirectoryPicker(page, browserParts([PARTS[1]!]));
  const transfer = await openImport(page);
  await transfer.getByTestId("import-file-input").setInputFiles(PARTS[0]!);
  await expect(transfer.getByTestId("preflight-set")).toContainText("3 parts");

  await transfer.getByTestId("import-button").click();
  await expect(transfer.getByTestId("import-notice")).toContainText(
    "No changes were made",
  );
  await expect(transfer.getByTestId("import-report")).toHaveCount(0);
});

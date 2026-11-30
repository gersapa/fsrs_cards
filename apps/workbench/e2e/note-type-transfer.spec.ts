import { readFile } from "node:fs/promises";

import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";


test("a note type exports to .fsznt and imports as a suffixed copy", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const sourceName = `E2E note type ${suffix}`;
  const created = await request.post(`/v1/note-types`, {
    data: { name: sourceName, clone_from: "basic" },
  });
  expect(created.ok()).toBeTruthy();
  const source = (await created.json()) as {
    note_type_id: string;
    name: string;
  };

  try {
    // Playwright cannot drive the native save picker; exercise the download
    // fallback that non-Chromium browsers use.
    await page.addInitScript(() => {
      Object.defineProperty(window, "showSaveFilePicker", {
        value: undefined,
        configurable: true,
      });
    });
    await page.goto("/");
    await openActivityPanel(page, "Note types", "Note Types");
    const panel = page.getByTestId("note-types-panel");
    await panel
      .getByRole("button", { name: new RegExp(source.name) })
      .click();
    await expect(
      panel.getByRole("heading", { name: source.name, exact: true }),
    ).toBeVisible();

    await panel.getByRole("button", { name: "Note type menu" }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      panel.getByRole("menuitem", { name: "Export…" }).click(),
    ]);
    const suggested = download.suggestedFilename();
    expect(suggested).toMatch(/^\d{8}_.+_default\.fsznt$/);
    expect(suggested).toContain(source.name);
    const path = await download.path();
    expect(path).not.toBeNull();
    const content = await readFile(path as string, "utf8");
    expect(JSON.parse(content)).toMatchObject({
      format: "fsrs-cards-note-type",
      format_version: 1,
      source: { kind: "custom" },
      note_type: { name: source.name },
    });

    await panel.getByRole("button", { name: "Note type menu" }).click();
    await panel.getByRole("menuitem", { name: "Import…" }).click();
    await panel.getByTestId("note-type-import-input").setInputFiles({
      name: "note-type.fsznt",
      mimeType: "application/json",
      buffer: Buffer.from(content, "utf8"),
    });

    const dialog = panel.getByRole("dialog", { name: "Import note type" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("textbox", { name: "Imported note type name" }),
    ).toHaveValue(`${source.name} (imported)`);
    await expect(
      dialog.getByText("Basic · 3 fields · 1 card type"),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByText(`Imported “${source.name} (imported)”`)).toBeVisible();
    await expect(
      panel.getByRole("heading", {
        name: `${source.name} (imported)`,
        exact: true,
      }),
    ).toBeVisible();

    await panel.getByRole("button", { name: "Note type menu" }).click();
    await panel.getByRole("menuitem", { name: "Import…" }).click();
    await panel.getByTestId("note-type-import-input").setInputFiles({
      name: "note-type.fsznt",
      mimeType: "application/json",
      buffer: Buffer.from(content, "utf8"),
    });
    const second = panel.getByRole("dialog", { name: "Import note type" });
    await expect(second).toBeVisible();
    await expect(
      second.getByRole("textbox", { name: "Imported note type name" }),
    ).toHaveValue(`${source.name} (imported 2)`);
    await second.getByRole("button", { name: "Import", exact: true }).click();
    await expect(
      page.getByText(`Imported “${source.name} (imported 2)”`),
    ).toBeVisible();
  } finally {
    const listed = (await (
      await request.get(`/v1/note-types`)
    ).json()) as Array<{ note_type_id: string; name: string }>;
    for (const type of listed) {
      if (type.name.startsWith(source.name)) {
        await request.delete(
          `/v1/note-types/${type.note_type_id}`,
        );
      }
    }
  }
});

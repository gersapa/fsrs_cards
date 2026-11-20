import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";


test("the note types activity edits fields, templates, and options", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const baseName = `Panel base ${suffix}`;
  const listed = (await (await request.get("/v1/note-types")).json()) as Array<{
    key: string;
  }>;
  const multipleChoice = listed.find((type) => type.key === "multiple_choice");
  expect(multipleChoice).toBeTruthy();
  const created = await request.post("/v1/note-types", {
    data: { name: baseName, clone_from: multipleChoice!.key },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: new RegExp(baseName) }).click();
  await expect(
    panel.getByRole("heading", { name: baseName, exact: true }),
  ).toBeVisible();

  await panel.getByRole("tab", { name: "Options" }).click();
  await panel.getByLabel("LaTeX header").fill("\begin{document}");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`Saved “${baseName}”`)).toBeVisible();

  await panel.getByRole("tab", { name: "Fields" }).click();
  await expect(panel.getByRole("list", { name: "Fields" })).toBeVisible();
  await panel.getByRole("tab", { name: "Templates" }).click();
  await expect(panel.getByRole("combobox", { name: "Template" })).toBeVisible();
  await expect(
    panel.getByRole("textbox", { name: "Front template" }),
  ).toHaveValue("{{front}}\n{{choices}}");

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await expect(panel.getByRole("menu").getByRole("separator")).toHaveCount(2);
  await expect(
    panel.getByRole("menuitem", { name: "Export…" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("menuitem", { name: "Import…" }),
  ).toBeVisible();
  await panel.getByRole("heading", { name: "Note types", exact: true }).click();
  await expect(panel.getByRole("menu")).toHaveCount(0);
  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Clone…" }).click();
  const clone = panel.getByRole("dialog", { name: "Clone note type" });
  await expect(
    clone.getByRole("textbox", { name: "Note type name" }),
  ).toHaveValue(`${baseName} (copy)`);
  await clone
    .getByRole("textbox", { name: "Note type name" })
    .fill(`Panel ${suffix}`);
  await clone.getByRole("button", { name: "Clone", exact: true }).click();
  await expect(panel.getByRole("button", { name: new RegExp(`Panel ${suffix}`) })).toBeVisible();

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Rename…" }).click();
  const rename = panel.getByRole("dialog", { name: "Rename note type" });
  await rename.getByRole("textbox", { name: "Note type name" }).fill(`Panel renamed ${suffix}`);
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: new RegExp(`Panel renamed ${suffix}`) }),
  ).toBeVisible();

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Delete…" }).click();
  const remove = panel.getByRole("alertdialog", { name: "Delete note type" });
  await expect(remove.getByText("No notes use it.")).toBeVisible();
  await remove.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: new RegExp(`Panel renamed ${suffix}`) }),
  ).toHaveCount(0);
});

test("a hidden default type is restored from the restore window", async ({
  page,
  request,
}) => {
  const listed = (await (await request.get(`/v1/note-types`)).json()) as Array<{
    note_type_id: string;
    key: string;
    name: string;
    fields: Array<{
      name: string;
      description: string | null;
      font_name: string | null;
      font_size: number | null;
      html_editor: boolean;
      rtl: boolean;
      collapsed: boolean;
      exclude_from_search: boolean;
      sort_field: boolean;
    }>;
  }>;
  const target = listed.find(
    (type) => type.key === "basic_optional_reversed",
  )!;
  const sortIndex = Math.max(
    0,
    target.fields.findIndex((field) => field.sort_field),
  );
  // Editing fields materializes a copy and hides the shared default, which is
  // the "default was modified" case the Restore window must recover.
  const materialized = await request.put(
    `/v1/note-types/${target.note_type_id}/fields`,
    {
      data: {
        fields: target.fields.map((field) => ({
          name: field.name,
          original_name: field.name,
          description: field.description,
          font_name: field.font_name,
          font_size: field.font_size,
          html_editor: field.html_editor,
          rtl: field.rtl,
          collapsed: field.collapsed,
          exclude_from_search: field.exclude_from_search,
        })),
        sort_field_index: sortIndex,
      },
    },
  );
  expect(materialized.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");

  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Restore…" }).click();
  const restore = panel.getByRole("dialog", { name: "Restore note type" });
  const option = restore
    .getByRole("option")
    .filter({ hasText: target.name })
    .first();
  await expect(option).toContainText("Hidden");
  await option.click();
  await restore.getByRole("button", { name: "OK", exact: true }).click();
  await expect(page.getByText(/Restored “/)).toBeVisible();
  await expect(
    panel
      .getByRole("button")
      .filter({ hasText: `${target.name} (restored)` })
      .first(),
  ).toBeVisible();
});

test("a type with notes cannot be deleted", async ({ page, request }) => {
  const suffix = Date.now();
  const name = `Used ${suffix}`;
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const cloned = await request.post(`/v1/note-types`, {
    data: { name, clone_from: "basic" },
  });
  expect(cloned.ok()).toBeTruthy();
  const clone = (await cloned.json()) as { key: string };
  const note = await request.post(`/v1/notes`, {
    data: {
      note_type: clone.key,
      deck_id: decks[0]!.deck_id,
      fields: { front: "Used note", back: "Answer" },
    },
  });
  expect(note.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await panel.getByRole("button", { name: new RegExp(name) }).click();
  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Delete…" }).click();
  const remove = panel.getByRole("alertdialog", { name: "Delete note type" });
  await expect(remove.getByText("1 note uses this type.")).toBeVisible();
  await expect(
    remove.getByRole("button", { name: "Delete", exact: true }),
  ).toBeDisabled();
  await remove.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("the note type list width is draggable and remembered", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  const pane = panel.getByTestId("note-type-list-pane");
  const separator = panel.getByTestId("note-type-list-separator");

  const before = (await pane.boundingBox())!.width;
  const box = (await separator.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, {
    steps: 6,
  });
  await page.mouse.up();

  await expect
    .poll(async () => (await pane.boundingBox())!.width)
    .toBeGreaterThan(before + 60);
  const dragged = (await pane.boundingBox())!.width;

  await page.reload();
  await expect(panel).toBeVisible();
  const restored = (await pane.boundingBox())!.width;
  expect(Math.abs(restored - dragged)).toBeLessThan(2);
});

test("the note type options control the Fast Add quick selector", async ({ page }) => {
  const suffix = Date.now();
  const name = `Quick ${suffix}`;

  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");

  // Create a throwaway custom Basic clone.
  await panel.getByRole("button", { name: /^Basic\b/ }).first().click();
  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Clone…" }).click();
  const prompt = panel.getByRole("dialog", { name: "Clone note type" });
  await prompt.getByRole("textbox", { name: "Note type name" }).fill(name);
  await prompt.getByRole("button", { name: "Clone", exact: true }).click();
  await panel.getByRole("button", { name: new RegExp(name) }).click();

  await panel.getByRole("tab", { name: "Options" }).click();
  const checkbox = panel.getByLabel("Include in quick note type selector");
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Saved “/)).toBeVisible();

  await page.getByTestId("add-note-shortcut").click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(
    dialog.getByLabel("Note type").locator("option", { hasText: name }),
  ).toHaveCount(1);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // Multiple Choice may be marked, but Fast Add cannot author it.
  await panel.getByRole("button", { name: /Multiple Choice/ }).click();
  await panel.getByRole("tab", { name: "Options" }).click();
  await expect(
    panel.getByText("Fast Add cannot author this note type"),
  ).toBeVisible();
  await panel
    .getByLabel("Include in quick note type selector")
    .check();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByTestId("add-note-shortcut").click();
  await expect(
    dialog.getByLabel("Note type").locator("option", { hasText: "Multiple Choice" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // Clean up the custom type so later specs see the default selector.
  await panel.getByRole("button", { name: new RegExp(name) }).click();
  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Delete…" }).click();
  const remove = panel.getByRole("alertdialog", { name: "Delete note type" });
  await remove.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(panel.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
});

test("a deleted note type's name asks before reuse", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const name = `Reserved ${suffix}`;
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>;
  const created = await request.post("/v1/note-types", {
    data: { name, clone_from: "basic" },
  });
  expect(created.ok()).toBeTruthy();
  const type = (await created.json()) as {
    note_type_id: string;
    key: string;
  };
  const note = await request.post("/v1/notes", {
    data: {
      note_type: type.key,
      deck_id: decks[0]!.deck_id,
      fields: { front: "Question", back: "Answer" },
    },
  });
  expect(note.ok()).toBeTruthy();
  const noteBody = (await note.json()) as { note_id: string };
  expect((await request.delete(`/v1/notes/${noteBody.note_id}`)).ok()).toBeTruthy();
  expect(
    (await request.delete(`/v1/note-types/${type.note_type_id}`)).ok(),
  ).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await panel.getByRole("button", { name: /^Basic\b/ }).first().click();
  await panel.getByRole("button", { name: "Note type menu" }).click();
  await panel.getByRole("menuitem", { name: "Clone…" }).click();
  const dialog = panel.getByRole("dialog", { name: "Clone note type" });
  await dialog.getByRole("textbox", { name: "Note type name" }).fill(name);
  await dialog.getByRole("button", { name: "Clone", exact: true }).click();
  await expect(dialog.getByText(/deleted note type/)).toBeVisible();
  await dialog.getByRole("button", { name: "Reuse name" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByRole("button", { name: new RegExp(name) })).toHaveCount(1);
});

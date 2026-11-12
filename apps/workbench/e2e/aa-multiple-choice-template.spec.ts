import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

import { openActivityPanel } from "./support/activity";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

async function endActiveSession(request: APIRequestContext): Promise<void> {
  const response = await request.get(`${API}/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string };
  } | null;
  if (active) {
    await request.post(`${API}/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function startDeckSession(page: Page, deckName: string): Promise<void> {
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Review" })
    .click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  const browserPanel = page.getByTestId("browser-panel");
  await browserPanel.getByLabel("Scope deck").selectOption({ label: deckName });
  await browserPanel.getByLabel("Randomization mode").selectOption("off");
  await browserPanel
    .getByLabel("Filtered set (every matching card, due or not)")
    .check();
  await browserPanel.getByLabel("Include new cards").check();
  await browserPanel.getByRole("button", { name: "Start set" }).click();
}

test("a multiple-choice card reveals the template back with letters", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `MC template deck ${suffix}`;
  const prompt = `MC template prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "multiple_choice",
      deck_id: deckId,
      fields: {
        front: prompt,
        choice_1: "Correct choice",
        choice_2: "Wrong choice",
        correct: "a",
      },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await startDeckSession(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt)).toBeVisible();

  const radio = review.getByRole("radio", { name: /Correct choice/ });
  await radio.check();
  // Selecting is only a visual reminder; the back stays hidden.
  await expect(review.getByText("Correct", { exact: true })).toHaveCount(0);
  await review.getByRole("button", { name: "Show answer" }).click();

  await expect(review.getByText("Correct", { exact: true })).toBeVisible();
  const correctRow = review.locator('[data-correct="true"]').first();
  await expect(correctRow).toBeVisible();
  const letter = await correctRow.getAttribute("data-choice-letter");
  expect(letter).toMatch(/^[a-l]\)$/);
  await expect(review.getByTestId("correct-answers")).toHaveText(letter!);

  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByText(prompt)).toHaveCount(0);
});

test("removing choices from the front produces a free-recall answer key", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  // Work on a clone so the shared built-in type keeps its normal template.
  const cloned = await request.post(`${API}/v1/note-types`, {
    data: { name: `MC recall type ${suffix}`, clone_from: "multiple_choice" },
  });
  expect(cloned.ok()).toBeTruthy();
  const clone = (await cloned.json()) as {
    note_type_id: string;
    key: string;
    templates: Array<{ key: string }>;
  };
  const saved = await request.put(
    `${API}/v1/note-types/${clone.note_type_id}/templates`,
    {
      data: {
        templates: [
          {
            name: "Multiple Choice",
            original_key: clone.templates[0]!.key,
            question: "{{front}}",
            answer:
              "{{front}}\n{{choices}}\n" +
              "Correct answer(s): {{correct_answers}}",
          },
        ],
      },
    },
  );
  expect(saved.ok()).toBeTruthy();
  const noteType = (await saved.json()) as { key: string };

  const deckName = `MC recall deck ${suffix}`;
  const prompt = `MC recall prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const note = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: noteType.key,
      deck_id: deckId,
      fields: {
        front: prompt,
        choice_1: "Correct choice",
        choice_2: "Wrong choice",
        correct: "a",
      },
    },
  });
  expect(note.ok()).toBeTruthy();

  await page.goto("/");
  await startDeckSession(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt)).toBeVisible();
  await expect(review.getByRole("radio")).toHaveCount(0);

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Correct answer(s):")).toBeVisible();
  await expect(review.getByText("a) Correct choice")).toBeVisible();
  // Self-graded: no selection and no Correct/Incorrect verdict.
  await expect(review.getByText("Correct", { exact: true })).toHaveCount(0);

  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByText(prompt)).toHaveCount(0);
});

test("the Cards window offers the generated tokens and a factory reset", async ({
  page,
}) => {
  await page.goto("/");
  await openActivityPanel(page, "Note types", "Note Types");
  const panel = page.getByTestId("note-types-panel");
  await panel.getByRole("button", { name: /Multiple Choice/ }).click();
  await panel.getByRole("tab", { name: "Templates" }).click();

  // Earlier specs may have switched this type to free recall; the factory
  // action restores the seeded Multiple Choice template text.
  await panel.getByRole("button", { name: "Card type options" }).click();
  await panel.getByRole("menuitem", { name: "Restore Factory Template" }).click();

  await expect(
    panel.getByRole("textbox", { name: "Front template" }),
  ).toHaveValue("{{front}}\n{{choices}}");
  await expect(
    panel.getByRole("combobox", { name: "Insert field" }),
  ).toContainText("choices (generated)");

  await panel
    .getByRole("region", { name: "Template" })
    .getByRole("tab", { name: "Back" })
    .click();
  await expect(
    panel.getByRole("textbox", { name: "Back template" }),
  ).toHaveValue(
    "{{front}}\n{{choices}}\n" +
      "Correct answer(s): {{correct_answers}}\n{{explanation}}",
  );
  const generated = panel.getByTestId("generated-tokens");
  await expect(
    generated.getByRole("button", { name: "{{choices}}" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    generated.getByRole("button", { name: "{{correct_answers}}" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel.getByRole("combobox", { name: "Insert field" }),
  ).toContainText("correct_answers (generated)");
});

test("a multi-answer card uses checkboxes and exact-set letters", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const cloned = await request.post(`${API}/v1/note-types`, {
    data: { name: `MC multi type ${suffix}`, clone_from: "multiple_choice" },
  });
  expect(cloned.ok()).toBeTruthy();
  const clone = (await cloned.json()) as {
    note_type_id: string;
    templates: Array<{ key: string }>;
  };
  const restored = await request.put(
    `${API}/v1/note-types/${clone.note_type_id}/templates`,
    {
      data: {
        templates: [
          {
            name: "Multiple Choice",
            original_key: clone.templates[0]!.key,
            question: "{{front}}\n{{choices}}",
            answer:
              "{{front}}\n{{choices}}\n" +
              "Correct answer(s): {{correct_answers}}",
          },
        ],
      },
    },
  );
  expect(restored.ok()).toBeTruthy();
  const enabled = await request.put(
    `${API}/v1/note-types/${clone.note_type_id}/options`,
    { data: { allows_multiple_correct: true } },
  );
  expect(enabled.ok()).toBeTruthy();
  const noteType = (await enabled.json()) as { key: string };

  const deckName = `MC multi deck ${suffix}`;
  const prompt = `MC multi prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const note = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: noteType.key,
      deck_id: deckId,
      fields: {
        front: prompt,
        choice_1: "Right one",
        choice_2: "Right two",
        choice_3: "Wrong one",
        correct: "a,b",
      },
    },
  });
  expect(note.ok()).toBeTruthy();

  await page.goto("/");
  await startDeckSession(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt)).toBeVisible();
  await expect(review.getByRole("checkbox")).toHaveCount(3);
  await review.getByRole("checkbox", { name: /Right one/ }).check();
  await review.getByRole("checkbox", { name: /Right two/ }).check();
  await review.getByRole("button", { name: "Show answer" }).click();

  await expect(review.getByText("Correct", { exact: true })).toBeVisible();
  const correctRows = review.locator('[data-correct="true"]');
  await expect(correctRows).toHaveCount(2);
  const letters = await correctRows.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-choice-letter")),
  );
  await expect(review.getByTestId("correct-answers")).toHaveText(
    `${letters[0]}, ${letters[1]}`,
  );

  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByText(prompt)).toHaveCount(0);
});

test("a one-answer note on a multi-capable type uses radios", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const cloned = await request.post(`${API}/v1/note-types`, {
    data: { name: `MC one-answer type ${suffix}`, clone_from: "multiple_choice" },
  });
  expect(cloned.ok()).toBeTruthy();
  const clone = (await cloned.json()) as { note_type_id: string; key: string };
  const enabled = await request.put(
    `${API}/v1/note-types/${clone.note_type_id}/options`,
    { data: { allows_multiple_correct: true } },
  );
  expect(enabled.ok()).toBeTruthy();

  const deckName = `MC one-answer deck ${suffix}`;
  const prompt = `MC one-answer prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const note = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: clone.key,
      deck_id: deckId,
      fields: {
        front: prompt,
        choice_1: "Only right",
        choice_2: "Wrong",
        correct: "a",
      },
    },
  });
  expect(note.ok()).toBeTruthy();

  await page.goto("/");
  await startDeckSession(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt)).toBeVisible();
  await expect(review.getByRole("radio")).toHaveCount(2);
  await expect(review.getByRole("checkbox")).toHaveCount(0);

  await review.getByRole("radio", { name: /Only right/ }).check();
  await review.getByRole("radio", { name: /Wrong/ }).check();
  await expect(review.getByRole("radio", { name: /Only right/ })).not.toBeChecked();
  await review.getByRole("radio", { name: /Only right/ }).check();

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Correct", { exact: true })).toBeVisible();
});

test("the preview window lays choices inline and reveals the back", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `MC preview deck ${suffix}`;
  const prompt = `MC preview prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "multiple_choice",
      deck_id: deckId,
      fields: {
        front: `${prompt}\n\nWhich choice is correct?`,
        choice_1: "Wrong one",
        choice_2: "Wrong two",
        choice_3: "Correct choice",
        correct: "c",
      },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "Open…", exact: true }).click();
  await notes.getByLabel("Search notes").fill(prompt);
  await notes.getByRole("button", { name: new RegExp(prompt) }).first().click();
  await notes.getByRole("button", { name: "Preview", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Preview" });
  await expect(dialog.getByText("Which choice is correct?")).toBeVisible();
  const row = dialog.locator("[data-choice-letter]").first();
  const controlBox = await row.locator("span").nth(0).boundingBox();
  const letterBox = await row.locator("span").nth(1).boundingBox();
  const textBox = await row.locator("span").nth(2).boundingBox();
  expect(Math.abs(letterBox!.y - textBox!.y)).toBeLessThan(2);
  expect(
    Math.abs(
      controlBox!.y + controlBox!.height / 2 -
        (letterBox!.y + letterBox!.height / 2),
    ),
  ).toBeLessThan(1);
  expect(
    await row.evaluate((node) => getComputedStyle(node).backgroundColor),
  ).toBe("rgba(0, 0, 0, 0)");
  const frontText = dialog.locator('[data-segment-kind="text"]').first();
  const rowFont = await row.evaluate((node) => ({
    size: getComputedStyle(node).fontSize,
    family: getComputedStyle(node).fontFamily,
  }));
  const frontFont = await frontText.evaluate((node) => ({
    size: getComputedStyle(node).fontSize,
    family: getComputedStyle(node).fontFamily,
  }));
  expect(rowFont).toEqual(frontFont);

  await dialog.getByRole("button", { name: "Show answer" }).click();
  await expect(dialog.getByTestId("correct-answers")).toHaveText("c)");
  const correctRow = dialog.locator('[data-correct="true"]').first();
  await expect(correctRow).toBeVisible();
  await expect(correctRow).toHaveAttribute("data-choice-letter", "c)");
});

test("a clone can use choice_1 through choice_12", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const cloned = await request.post(`${API}/v1/note-types`, {
    data: { name: `MC twelve type ${suffix}`, clone_from: "multiple_choice" },
  });
  expect(cloned.ok()).toBeTruthy();
  const clone = (await cloned.json()) as {
    note_type_id: string;
    key: string;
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
    templates: Array<{ key: string }>;
  };
  const existing = new Map(clone.fields.map((field) => [field.name, field]));
  const order = [
    "front",
    ...Array.from({ length: 12 }, (_, index) => `choice_${index + 1}`),
    "correct",
    "explanation",
  ];
  const fields = order.map((name) => {
    const source = existing.get(name);
    return {
      name,
      original_name: source ? name : null,
      description: source?.description ?? null,
      font_name: source?.font_name ?? null,
      font_size: source?.font_size ?? null,
      html_editor: source?.html_editor ?? false,
      rtl: source?.rtl ?? false,
      collapsed: source?.collapsed ?? false,
      exclude_from_search: source?.exclude_from_search ?? false,
    };
  });
  const sortIndex = Math.max(
    0,
    clone.fields.findIndex((field) => field.sort_field),
  );
  const updated = await request.put(
    `${API}/v1/note-types/${clone.note_type_id}/fields`,
    { data: { fields, sort_field_index: sortIndex } },
  );
  expect(updated.ok()).toBeTruthy();
  const enabled = await request.put(
    `${API}/v1/note-types/${clone.note_type_id}/options`,
    { data: { allows_multiple_correct: true } },
  );
  expect(enabled.ok()).toBeTruthy();

  const deckName = `MC twelve deck ${suffix}`;
  const prompt = `MC twelve prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const note = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: clone.key,
      deck_id: deckId,
      fields: {
        front: prompt,
        ...Object.fromEntries(
          Array.from({ length: 12 }, (_, index) => [
            `choice_${index + 1}`,
            `Choice ${index + 1}`,
          ]),
        ),
        correct: "k,l",
      },
    },
  });
  expect(note.ok()).toBeTruthy();

  await page.goto("/");
  await startDeckSession(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt)).toBeVisible();
  await expect(review.getByRole("checkbox")).toHaveCount(12);
  await review.getByRole("checkbox", { name: /Choice 11/ }).check();
  await review.getByRole("checkbox", { name: /Choice 12/ }).check();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Correct", { exact: true })).toBeVisible();
  const correctRows = review.locator('[data-correct="true"]');
  await expect(correctRows).toHaveCount(2);
  const letters = await correctRows.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-choice-letter")),
  );
  expect(letters.every((letter) => letter && /^[a-l]\)$/.test(letter))).toBe(
    true,
  );
  await expect(review.getByTestId("correct-answers")).toHaveText(
    `${letters[0]}, ${letters[1]}`,
  );
});

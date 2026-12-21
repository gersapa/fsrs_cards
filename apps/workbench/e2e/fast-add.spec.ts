import {
  expect,
  test,
  type Locator,
  type Page,
} from "./fixtures/test";

import { expectFieldValue, pasteHtml, pasteText } from "./support/fields";
import { PNG_1X1, WEBP_1X1 } from "./support/media";


interface ImageFile {
  name: string;
  type: string;
  buffer: Buffer;
}

async function dispatchImageFiles(
  field: Locator,
  eventName: "paste" | "drop",
  files: readonly ImageFile[],
) {
  await field.evaluate(
    (element, payload) => {
      const data = new DataTransfer();
      for (const file of payload.files) {
        const bytes = Uint8Array.from(atob(file.base64), (character) =>
          character.charCodeAt(0),
        );
        data.items.add(new File([bytes], file.name, { type: file.type }));
      }
      if (payload.eventName === "paste") {
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
      } else {
        element.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: data,
          }),
        );
      }
    },
    {
      eventName,
      files: files.map((file) => ({
        name: file.name,
        type: file.type,
        base64: file.buffer.toString("base64"),
      })),
    },
  );
}

async function openFastAdd(page: Page) {
  await page.goto("/");
  await page.getByTestId("add-note-shortcut").click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("Fast Add surfaces its help and capture tip", async ({ page }) => {
  const dialog = await openFastAdd(page);
  const tip = dialog.getByTestId("capture-tip");
  await expect(tip).toContainText("==answer|hint==");
  await expect(tip).toContainText("question::answer");
  await expect(
    dialog.getByRole("button", { name: "Help for Fast Add" }),
  ).toBeVisible();
});

test("the fast-add shortcut opens the dialog", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await expect(page.getByTestId("add-note-shortcut")).toHaveAttribute(
    "title",
    "Quick note (Ctrl + Alt + N)",
  );
  await page.keyboard.press("Control+Alt+N");
  await expect(page.getByRole("dialog", { name: "Add note" })).toBeVisible();
});

test("Fast Add saves from the keyboard and stays open for the next note", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const answer = dialog.getByRole("textbox", { name: "Back" });
  const token = `Fast add ${Date.now()}`;

  await expect(question).toBeFocused();
  await question.fill(token);
  await page.keyboard.press("Tab");
  await expect(answer).toBeFocused();
  await answer.fill("Keyboard answer");
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Deck")).toBeFocused();
  await page.keyboard.press("Tab");
  const tags = dialog.getByLabel("Tags");
  await expect(tags).toBeFocused();
  await tags.type("fasttag");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Save" })).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(question).toHaveValue("");
  await expect(answer).toHaveValue("");
  await expect(question).toBeFocused();
  await expect(dialog.getByText(/Saved to/)).toBeVisible();

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string>; tags: string[] }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.front).toBe(token);
  expect(body.items[0]!.fields.back).toBe("Keyboard answer");
  expect(body.items[0]!.tags).toEqual(["fasttag"]);
});

test("Fast Add saves a question without an answer", async ({ page, request }) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const token = `Question only ${Date.now()}`;

  await question.fill(token);
  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.back).toBe("");
});

test("Ctrl+Enter leaves the Fast Add draft unsaved", async ({ page, request }) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const token = `Enter does not save ${Date.now()}`;
  await question.fill(token);

  await page.keyboard.press("Control+Enter");
  await page.keyboard.press("Control+Shift+Enter");
  await expect(dialog).toBeVisible();
  await expect(question).toHaveValue(token);
  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  expect((await response.json()) as { total: number }).toMatchObject({
    total: 0,
  });
});

test("Escape closes Fast Add, restores focus, and keeps the draft", async ({
  page,
}) => {
  await page.goto("/");
  const add = page.getByTestId("add-note-shortcut");
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  const question = dialog.getByRole("textbox", { name: "Front" });
  const draft = `Draft kept ${Date.now()}`;

  await question.fill(draft);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();

  await add.click();
  await expect(question).toHaveValue(draft);
});

test("Escape closes Fast Add when focus is outside a field", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("add-note-shortcut").click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("heading", { name: "Add note" }).click();
  await page.keyboard.press("Escape");

  await expect(dialog).toHaveCount(0);
});

test("Fast Add grows with the text and rejects an empty question", async ({
  page,
}) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const oneLine = await question.evaluate(
    (element) => element.getBoundingClientRect().height,
  );

  await question.fill("Line one\nLine two\nLine three");
  const threeLines = await question.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(threeLines).toBeGreaterThan(oneLine + 20);

  await question.fill("");
  await page.keyboard.press("Control+s");
  await expect(dialog.getByRole("alert")).toContainText("Front is required.");
  await expect(question).toBeFocused();
  await expect(dialog).toBeVisible();
});

test("Fast Add saves once when Ctrl+S is pressed twice", async ({
  page,
  request,
}) => {
  await page.route("**/v1/notes", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.continue();
  });

  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const token = `Double submit ${Date.now()}`;
  await question.fill(token);
  await page.keyboard.press("Control+s");
  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as { total: number };
  expect(body.total).toBe(1);
});

test("Fast Add includes suggested tags while the Tags field is untouched", async ({
  page,
  request,
}) => {
  const token = `semantic ${Date.now()}`;
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  for (let index = 0; index < 6; index += 1) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: decks[0]!.deck_id,
        fields: {
          front: `${token} shared phrase ${index}`,
          back: "shared answer phrase",
        },
        tags: ["fastsuggest"],
      },
    });
    expect(created.ok()).toBeTruthy();
  }
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const indexed = await request.post(`/v1/retrieval/index`, {
      data: { limit: 200 },
    });
    const body = (await indexed.json()) as { remaining: number };
    if (body.remaining === 0) {
      break;
    }
  }

  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  await question.fill(`${token} shared phrase`);
  await expect(dialog.getByText("Suggested tags (included)")).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    dialog.getByRole("button", { name: /suggested tag fastsuggest/i }),
  ).toBeVisible();

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    items: Array<{ tags: string[] }>;
  };
  expect(body.items[0]!.tags).toContain("fastsuggest");
});

test("typing tags turns suggestions into opt-in chips", async ({ page, request }) => {
  const token = `semantic typed ${Date.now()}`;
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  for (let index = 0; index < 6; index += 1) {
    await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: decks[0]!.deck_id,
        fields: {
          front: `${token} shared phrase ${index}`,
          back: "shared answer phrase",
        },
        tags: ["fastsuggest"],
      },
    });
  }
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const indexed = await request.post(`/v1/retrieval/index`, {
      data: { limit: 200 },
    });
    const body = (await indexed.json()) as { remaining: number };
    if (body.remaining === 0) {
      break;
    }
  }

  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const tags = dialog.getByLabel("Tags");
  await question.fill(`${token} shared phrase`);
  await tags.fill("mytag");
  await expect(dialog.getByText("Suggested tags (click to add)")).toBeVisible({
    timeout: 20_000,
  });
  await tags.fill("");
  await expect(dialog.getByText("Suggested tags (included)")).toBeVisible();
  await tags.fill("mytag");

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    items: Array<{ tags: string[] }>;
  };
  expect(body.items[0]!.tags).toEqual(["mytag"]);
});

test("Fast Add explains when tag suggestions are suppressed", async ({
  page,
}) => {
  await page.route("**/v1/retrieval/suggest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        tags: [],
        decks: [],
        indexed: 0,
        total: 0,
        coverage: 0,
      }),
    });
  });

  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  await question.fill("A question long enough to request suggestions");
  await expect(
    dialog.getByText("Tag suggestions need a more complete search index."),
  ).toBeVisible({ timeout: 20_000 });
});

test("Fast Add offers Basic and Cloze and remembers the chosen type", async ({
  page,
}) => {
  const dialog = await openFastAdd(page);
  const typeSelect = dialog.getByLabel("Note type");
  await expect(typeSelect.locator("option")).toHaveText(["Basic", "Cloze"]);
  await expect(typeSelect.locator("option:checked")).toHaveText("Basic");
  await typeSelect.selectOption({ label: "Cloze" });
  await expect(
    dialog.getByRole("textbox", { name: "Back" }),
  ).toHaveCount(0);

  await page.keyboard.press("Escape");
  await page.getByTestId("add-note-shortcut").click();
  await expect(dialog.getByLabel("Note type")).toHaveValue(
    await typeSelect.inputValue(),
  );
  await expect(
    dialog.getByLabel("Note type").locator("option:checked"),
  ).toHaveText("Cloze");

  await page.reload();
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await page.getByTestId("add-note-shortcut").click();
  await expect(
    page.getByRole("dialog", { name: "Add note" })
      .getByLabel("Note type")
      .locator("option:checked"),
  ).toHaveText("Cloze");
});

test("Fast Add wraps a selection with the cloze icon", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  await dialog.getByLabel("Note type").selectOption({ label: "Cloze" });
  const text = dialog.getByRole("textbox", { name: "Text" });
  const token = `Cloze ${Date.now()}`;
  const phrase = "the powerhouse of the cell";
  await text.fill(`${token}: ${phrase}`);
  await text.evaluate((element, needle) => {
    const area = element as HTMLTextAreaElement;
    const index = area.value.indexOf(needle);
    area.focus();
    area.setSelectionRange(index, index + needle.length);
  }, "powerhouse");

  await dialog.getByRole("button", { name: "Insert cloze deletion" }).click();
  await expect(text).toHaveValue(
    `${token}: the {{c1::powerhouse}} of the cell`,
  );

  await page.keyboard.press("Control+s");
  await expect(text).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.text).toBe(
    `${token}: the {{c1::powerhouse}} of the cell`,
  );
});

test("Fast Add turns ==answer|hint== into a Cloze note and can undo", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  const token = `Cloze sugar ${Date.now()}`;
  const question = dialog.getByRole("textbox", { name: "Front" });
  const value = `${token} is ==red|basic color==`;

  await question.fill(value);
  await expect(
    dialog.getByLabel("Note type").locator("option:checked"),
  ).toHaveText("Cloze");
  await expect(dialog.getByRole("textbox", { name: "Text" })).toHaveValue(
    `${token} is {{c1::red::basic color}}`,
  );
  await expect(dialog.getByTestId("capture-notice")).toContainText(
    "Switched to Cloze",
  );

  await dialog.getByRole("button", { name: "Undo" }).click();
  await expect(
    dialog.getByLabel("Note type").locator("option:checked"),
  ).toHaveText("Basic");
  await expect(
    dialog.getByRole("textbox", { name: "Front" }),
  ).toHaveValue(value);

  const restored = dialog.getByRole("textbox", { name: "Front" });
  await restored.fill("");
  await restored.fill(value);
  await expect(dialog.getByRole("textbox", { name: "Text" })).toHaveValue(
    `${token} is {{c1::red::basic color}}`,
  );
  await page.keyboard.press("Control+s");
  await expect(dialog.getByRole("textbox", { name: "Text" })).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.text).toBe(
    `${token} is {{c1::red::basic color}}`,
  );
});

test("Fast Add splits a pasted question::answer", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  const token = `Split ${Date.now()}`;
  const question = dialog.getByRole("textbox", { name: "Front" });
  const answer = dialog.getByRole("textbox", { name: "Back" });

  await pasteText(question, `${token}::Pasted answer`);
  await expect(question).toHaveValue(token);
  await expect(answer).toHaveValue("Pasted answer");

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.front).toBe(token);
  expect(body.items[0]!.fields.back).toBe("Pasted answer");
});

test("Fast Add splits a pasted multiline note at a :: line", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  const token = `Multiline ${Date.now()}`;
  const question = dialog.getByRole("textbox", { name: "Front" });
  const answer = dialog.getByRole("textbox", { name: "Back" });

  await pasteText(question, `${token}\nsecond line\n::\nFour`);
  await expect(question).toHaveValue(`${token}\nsecond line`);
  await expect(answer).toHaveValue("Four");

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.front).toBe(`${token}\nsecond line`);
  expect(body.items[0]!.fields.back).toBe("Four");
});

test("Fast Add rejects a cloze note without a deletion", async ({ page }) => {
  const dialog = await openFastAdd(page);
  await dialog.getByLabel("Note type").selectOption({ label: "Cloze" });
  const text = dialog.getByRole("textbox", { name: "Text" });
  await text.fill("No deletion here");
  await page.keyboard.press("Control+s");
  await expect(dialog.getByRole("alert")).toContainText("deletion");
  await expect(dialog).toBeVisible();
  await expect(text).toBeFocused();
});

test("Fast Add uploads a pasted image and saves the reference", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const token = `Pasted image ${Date.now()}`;
  await question.fill(`${token} `);

  await dispatchImageFiles(question, "paste", [
    { name: "paste.png", type: "image/png", buffer: PNG_1X1 },
  ]);
  await expect(question).toHaveValue(
    /!\[paste\]\(media:[0-9a-f-]{36}\)/,
  );

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.front).toContain("media:");
});

test("Fast Add uploads a dropped image into the answer", async ({
  page,
  request,
}) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const answer = dialog.getByRole("textbox", { name: "Back" });
  const token = `Dropped image ${Date.now()}`;
  await question.fill(token);
  await answer.fill("Drop answer ");
  await answer.click();

  await dispatchImageFiles(answer, "drop", [
    { name: "drop.webp", type: "image/webp", buffer: WEBP_1X1 },
  ]);
  await expect(answer).toHaveValue(/media:[0-9a-f-]{36}/);

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.back).toContain("media:");
});

test("Fast Add inserts several pasted images in order", async ({ page }) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  await question.fill("Two images ");

  await dispatchImageFiles(question, "paste", [
    { name: "one.png", type: "image/png", buffer: PNG_1X1 },
    { name: "two.webp", type: "image/webp", buffer: WEBP_1X1 },
  ]);

  await expect
    .poll(async () => (await question.inputValue()).match(/media:/g)?.length ?? 0)
    .toBe(2);
  expect(await question.inputValue()).toContain("\n\n");
});

test("Fast Add reports an unsupported image and inserts nothing", async ({
  page,
}) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  await question.fill("Unsupported ");

  await dispatchImageFiles(question, "paste", [
    {
      name: "animation.gif",
      type: "image/gif",
      buffer: Buffer.from("R0lGODlhAQABAAAAACw=", "base64"),
    },
  ]);

  await expect(dialog.getByText(/PNG, JPEG, WebP, or SVG/)).toBeVisible();
  await expect(question).toHaveValue("Unsupported ");
  await expect(question).not.toHaveValue(/media:/);
});

test("Fast Add waits for an image upload before saving", async ({
  page,
  request,
}) => {
  let releaseUpload: () => void = () => {};
  const uploadGate = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  await page.route("**/v1/media", async (route) => {
    if (route.request().method() === "POST") {
      await uploadGate;
    }
    await route.continue();
  });

  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const token = `Slow image ${Date.now()}`;
  await question.fill(`${token} `);

  await dispatchImageFiles(question, "paste", [
    { name: "slow.png", type: "image/png", buffer: PNG_1X1 },
  ]);
  const save = dialog.getByRole("button", { name: "Save" });
  await expect(dialog.getByText(/Uploading 1 media file/)).toBeVisible();
  await expect(save).toBeDisabled();

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue(`${token} `);

  releaseUpload();
  await expect(question).toHaveValue(/media:[0-9a-f-]{36}/);
  await expect(save).toBeEnabled();

  await page.keyboard.press("Control+s");
  await expect(question).toHaveValue("");

  const response = await request.get(`/v1/browser/cards`, {
    params: { query: token },
  });
  const body = (await response.json()) as {
    total: number;
    items: Array<{ fields: Record<string, string> }>;
  };
  expect(body.total).toBe(1);
  expect(body.items[0]!.fields.front).toContain("media:");
});

test("Fast Add keeps pasted rich formatting as Markdown", async ({ page }) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  await pasteHtml(
    question,
    '<p><strong>Bold</strong> and <a href="https://example.com/a">link</a></p>' +
      "<ul><li>One</li><li>Two</li></ul>",
    "Bold and link",
  );
  await expect(question).toHaveValue(
    "**Bold** and [link](<https://example.com/a>)\n\n- One\n- Two",
  );
});

test("Fast Add normalizes Obsidian inline math on paste", async ({ page }) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  await pasteText(question, "Energy is $E = mc^2$.");
  await expect(question).toHaveValue("Energy is \\(E = mc^2\\).");
});

test("Fast Add hands the current draft to the full Notes editor", async ({
  page,
}) => {
  const dialog = await openFastAdd(page);
  const question = dialog.getByRole("textbox", { name: "Front" });
  const answer = dialog.getByRole("textbox", { name: "Back" });
  await question.fill("Handoff question");
  await answer.fill("Handoff answer");
  await dialog.getByLabel("Tags").fill("handoff, paste");
  await dialog.getByTestId("open-in-editor").click();

  await expect(dialog).toHaveCount(0);
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
    "Handoff question",
  );
  await expectFieldValue(
    notes.getByRole("textbox", { name: /back/i }),
    "Handoff answer",
  );
  await expect(notes.getByLabel("Tags")).toHaveValue("handoff, paste");

  // The Quick Note draft is gone when the dialog next opens.
  await page.getByTestId("add-note-shortcut").click();
  const reopened = page.getByRole("dialog", { name: "Add note" });
  await expect(reopened.getByRole("textbox", { name: "Front" })).toHaveValue("");
});

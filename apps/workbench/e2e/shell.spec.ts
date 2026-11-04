import { expect, test, type Locator } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

test("the workbench shell loads and reaches the API", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("activity-bar")).toBeVisible();
  await expect(page.getByText("FSRS Cards", { exact: false }).first()).toBeVisible();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(page.getByText("API connected")).toBeVisible();
});

test("the review stream opens without a Start a session button", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-scope")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Start a session" }),
  ).toHaveCount(0);
});

test("the assistant renders markdown replies", async ({ page }) => {  await page.route("https://api.anthropic.com/**", async (route) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [
          {
            type: "text",
            text: "## Study tips\n\n- **Review** daily\n- Take breaks\n\nUse `short` sessions.",
          },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary.getByRole("button", { name: "Add API key" }).click();
  const dialog = page.getByRole("dialog", { name: "Assistant settings" });
  await dialog.getByLabel("API key").fill("sk-ant-test-1234");
  await dialog.getByRole("button", { name: "Save" }).click();

  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("How should I study?");
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByRole("heading", { name: "Study tips" }),
  ).toBeVisible();
  await expect(conversation.locator("strong")).toHaveText("Review");
  await expect(conversation.locator("li")).toHaveCount(2);
  await expect(conversation.locator("code")).toHaveText("short");

  await secondary.getByRole("button", { name: "Chat history" }).click();
  const drawer = secondary.getByLabel("Recents");
  await expect(
    drawer.getByRole("button", {
      name: "How should I study?",
      exact: true,
    }),
  ).toBeVisible();

  await page.reload();
  const reloaded = page.getByTestId("secondary-sidebar");
  await expect(
    reloaded.getByRole("textbox", { name: "Message the assistant" }),
  ).toBeVisible();
  await reloaded.getByRole("button", { name: "Chat history" }).click();
  await expect(
    reloaded
      .getByLabel("Recents")
      .getByRole("button", { name: "How should I study?", exact: true }),
  ).toBeVisible();
  await reloaded
    .getByLabel("Recents")
    .getByRole("button", { name: "How should I study?", exact: true })
    .click();
  await expect(
    reloaded
      .getByLabel("Assistant conversation")
      .getByRole("heading", { name: "Study tips" }),
  ).toBeVisible();
});

test("the fixed sidebar Notes shortcut opens the notes pane", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
});

test("the assistant stores masked keys per provider", async ({ page }) => {
  const anthropicKey = "sk-ant-test-1234567890";
  const openaiKey = "sk-openai-test-abcdef4321";
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await expect(
    secondary.getByRole("button", { name: "Chat history" }),
  ).toBeVisible();

  await secondary.getByRole("button", { name: "Add API key" }).click();
  const dialog = page.getByRole("dialog", { name: "Assistant settings" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Provider")).toHaveValue("anthropic");
  await dialog.getByLabel("API key").fill(anthropicKey);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  await secondary.getByRole("button", { name: "Chat history" }).click();
  await expect(
    secondary.getByRole("heading", { name: "Assistant" }),
  ).toBeVisible();
  await secondary.getByRole("button", { name: "Assistant settings" }).click();

  const secondDialog = page.getByRole("dialog", { name: "Assistant settings" });
  await expect(
    secondDialog.getByText("****7890", { exact: true }),
  ).toBeVisible();
  await secondDialog.getByLabel("Provider").selectOption("openai");
  await expect(
    secondDialog.getByText("No key saved for OpenAI."),
  ).toBeVisible();
  await secondDialog.getByLabel("API key").fill(openaiKey);
  await secondDialog.getByRole("button", { name: "Save" }).click();

  await secondary.getByRole("button", { name: "Chat history" }).click();
  await secondary.getByRole("button", { name: "Assistant settings" }).click();
  await expect(
    page.getByRole("dialog", { name: "Assistant settings" }).getByText(
      "****4321",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Assistant settings" })
    .getByRole("button", { name: "Cancel" })
    .click();

  await page.reload();
  const reloaded = page.getByTestId("secondary-sidebar");
  await expect(
    reloaded.getByRole("textbox", { name: "Message the assistant" }),
  ).toBeEnabled();
  await reloaded.getByRole("button", { name: "Chat history" }).click();
  await reloaded.getByRole("button", { name: "Assistant settings" }).click();
  await expect(
    page.getByRole("dialog", { name: "Assistant settings" }).getByText(
      "****4321",
      { exact: true },
    ),
  ).toBeVisible();
});

test("assistant history rows pin, rename, and delete conversations", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const now = new Date().toISOString();
    localStorage.setItem(
      "fsrs-cards.assistant.conversations.v1",
      JSON.stringify([
        {
          id: "alpha",
          title: "Alpha chat",
          createdAt: now,
          updatedAt: now,
          pinned: false,
          archived: false,
          messages: [{ role: "user", content: "Alpha" }],
        },
        {
          id: "beta",
          title: "Beta chat",
          createdAt: now,
          updatedAt: now,
          pinned: false,
          archived: false,
          messages: [{ role: "user", content: "Beta" }],
        },
      ]),
    );
    localStorage.setItem("fsrs-cards.assistant.active.v1", "alpha");
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary.getByRole("button", { name: "Chat history" }).click();

  const recents = secondary.getByLabel("Recents");
  await recents
    .getByRole("button", { name: "Options for Alpha chat" })
    .click();
  await secondary.getByRole("menuitem", { name: "Pin", exact: true }).click();

  const pinned = secondary.getByLabel("Pinned");
  await expect(pinned.getByRole("button", { name: "Alpha chat", exact: true })).toBeVisible();

  await pinned
    .getByRole("button", { name: "Options for Alpha chat" })
    .click();
  await secondary.getByRole("menuitem", { name: "Rename" }).click();
  const renameInput = secondary.getByRole("textbox", {
    name: "Rename conversation",
  });
  await renameInput.fill("Alpha renamed");
  await renameInput.press("Enter");
  await expect(
    pinned.getByRole("button", { name: "Alpha renamed", exact: true }),
  ).toBeVisible();

  await pinned
    .getByRole("button", { name: "Options for Alpha renamed" })
    .click();
  await secondary.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await secondary
    .getByRole("menuitem", { name: "Confirm delete", exact: true })
    .click();
  await expect(
    secondary.getByRole("button", { name: "Alpha renamed", exact: true }),
  ).toHaveCount(0);
  await expect(
    secondary
      .getByLabel("Recents")
      .getByRole("button", { name: "Beta chat", exact: true }),
  ).toBeVisible();
});

test("assistant text size scales only the chat and persists", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  const input = secondary.getByRole("textbox", {
    name: "Message the assistant",
  });
  const before = await input.evaluate(
    (element) => getComputedStyle(element).fontSize,
  );

  await secondary.getByRole("button", { name: "Add API key" }).click();
  const dialog = page.getByRole("dialog", { name: "Assistant settings" });
  await dialog.getByRole("button", { name: "Increase text size" }).click();
  await dialog.getByRole("button", { name: "Increase text size" }).click();
  await expect(dialog.getByText("120%", { exact: true })).toBeVisible();

  const after = await input.evaluate(
    (element) => getComputedStyle(element).fontSize,
  );
  expect(parseFloat(after)).toBeGreaterThan(parseFloat(before));
  const appFont = await page.evaluate(
    () => getComputedStyle(document.documentElement).fontSize,
  );
  expect(parseFloat(appFont)).toBe(16);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.reload();
  const reloaded = page.getByTestId("secondary-sidebar");
  await reloaded.getByRole("button", { name: "Add API key" }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Assistant settings" })
      .getByText("120%", { exact: true }),
  ).toBeVisible();
  const persisted = await reloaded
    .getByRole("textbox", { name: "Message the assistant" })
    .evaluate((element) => getComputedStyle(element).fontSize);
  expect(parseFloat(persisted)).toBeCloseTo(15.6, 1);
});

test("the assistant searches the web through DeepSeek V4 Pro", async ({
  page,
}) => {
  const bodies: Array<{
    model?: string;
    tools?: Array<{ type?: string }>;
  }> = [];
  await page.route("https://api.deepseek.com/**", async (route) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    bodies.push(
      JSON.parse(route.request().postData() ?? "{}") as (typeof bodies)[number],
    );
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "completed",
        output: [
          { type: "web_search_call", status: "completed" },
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "I searched the web and found the FSRS paper.",
              },
            ],
          },
        ],
      }),
    });
  });

  await page.addInitScript(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "deepseek");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.deepseek.v1",
      "sk-deepseek-test",
    );
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  const model = secondary.getByLabel("Model");
  await expect(model).toHaveValue("deepseek-v4-pro");

  await model.selectOption("deepseek-flash");
  await expect(
    secondary.getByText("V4.1 Flash ignores web search.", { exact: false }),
  ).toBeVisible();
  await model.selectOption("deepseek-v4-pro");

  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Find the FSRS paper on the web");
  await secondary.getByRole("button", { name: "Send message" }).click();

  await expect(
    secondary.getByLabel("Assistant conversation"),
  ).toContainText("I searched the web and found the FSRS paper.");
  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.model).toBe("deepseek-v4-pro");
  expect(bodies[0]?.tools).toContainEqual({ type: "web_search" });
});

test("the assistant reads the library through a tool call", async ({ page }) => {
  let calls = 0;
  await page.route("https://api.anthropic.com/**", async (route) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    calls += 1;
    const content =
      calls === 1
        ? [
            {
              type: "tool_use",
              id: "toolu_1",
              name: "search_cards",
              input: { query: "mitosis" },
            },
          ]
        : [{ type: "text", text: "You have no mitosis cards." }];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_test_${calls}`,
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content,
        stop_reason: calls === 1 ? "tool_use" : "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary.getByRole("button", { name: "Add API key" }).click();
  const dialog = page.getByRole("dialog", { name: "Assistant settings" });
  await dialog.getByRole("button", { name: "Allow access…" }).click();
  await dialog.getByRole("button", { name: "Allow", exact: true }).click();
  await dialog.getByLabel("API key").fill("sk-ant-test-1234");
  await dialog.getByRole("button", { name: "Save" }).click();

  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Do I have mitosis cards?");
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("You have no mitosis cards."),
  ).toBeVisible();
  const receipts = conversation.getByText("Library lookups (1)");
  await expect(receipts).toBeVisible();
  await receipts.click();
  await expect(conversation.getByText(/Searched cards for/)).toBeVisible();
  expect(calls).toBe(2);
});

test("assistant library access is consented per provider and persists", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary.getByRole("button", { name: "Add API key" }).click();
  const dialog = page.getByRole("dialog", { name: "Assistant settings" });

  await expect(
    dialog.getByRole("button", { name: "Allow access…" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Allow access…" }).click();
  await expect(
    dialog.getByText(/Allow the assistant to send your note and card content/),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Revoke access" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await secondary.getByRole("button", { name: "Add API key" }).click();
  const reopened = page.getByRole("dialog", { name: "Assistant settings" });
  await expect(
    reopened.getByRole("button", { name: "Revoke access" }),
  ).toBeVisible();
  await reopened.getByLabel("Provider").selectOption("openai");
  await expect(
    reopened.getByRole("button", { name: "Allow access…" }),
  ).toBeVisible();
  await reopened.getByLabel("Provider").selectOption("anthropic");
  await expect(
    reopened.getByRole("button", { name: "Revoke access" }),
  ).toBeVisible();
  await reopened.getByRole("button", { name: "Cancel" }).click();
});

test("panes replace each other, split, and reset without tabs", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);

  // Opening a panel replaces the central pane; no tab strip appears.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.getByTestId("welcome-panel")).toHaveCount(0);
  await expect(page.locator(".dv-tab:visible")).toHaveCount(0);

  await page.waitForFunction(() => {
    const raw = window.localStorage.getItem("fsrs-cards.workspace.layout.v1");
    if (!raw) {
      return false;
    }
    try {
      const parsed = JSON.parse(raw) as { panels?: unknown[] };
      return Array.isArray(parsed.panels) && parsed.panels.length === 1;
    } catch {
      return false;
    }
  });
  await page.reload();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.locator(".dv-tab:visible")).toHaveCount(0);

  // The dock controls split the area and each group keeps one pane.
  await page.getByRole("button", { name: "Split vertically" }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(2);
  await page.getByRole("button", { name: "Split horizontally" }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(3);

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Statistics", exact: true })
    .click();
  await expect(page.getByTestId("statistics-panel")).toHaveCount(1);
  await expect(page.getByTestId("notes-panel")).toHaveCount(2);

  await page.getByRole("button", { name: "Close pane" }).click();
  await expect(page.getByTestId("statistics-panel")).toHaveCount(0);

  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("button", { name: /Reset layout/ }).click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // Reset layout is also an icon pinned to the bottom of the fixed activity bar.
  await page.getByRole("button", { name: "Split vertically" }).click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(2);
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Reset layout" })
    .click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
});

test("the header breadcrumb arrows walk pane history", async ({ page }) => {
  await page.goto("/");
  const back = page.getByRole("button", { name: "Previous pane" });
  const forward = page.getByRole("button", { name: "Next pane" });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();

  // Opening Notes replaces Welcome; Back restores the pane it replaced.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.getByTestId("welcome-panel")).toHaveCount(0);
  await expect(back).toBeEnabled();
  await expect(forward).toBeDisabled();

  await back.click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(forward).toBeEnabled();

  await forward.click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(1);
  await expect(page.getByTestId("welcome-panel")).toHaveCount(0);
});

test("the editor closes to the previous pane and warns about unsaved work", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  // An untouched editor closes without a warning.
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // Typing marks the note dirty, so Close asks before discarding.
  await page.getByTestId("notes-shortcut").click();
  const reopened = page.getByTestId("notes-panel");
  await reopened.getByRole("textbox", { name: /front/i }).fill("unsaved front");
  await reopened.getByRole("button", { name: "Close", exact: true }).click();
  const warning = page.getByRole("dialog", { name: "Close without saving" });
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Keep editing" }).click();
  await expect(warning).toHaveCount(0);
  await expect(reopened).toBeVisible();

  await reopened.getByRole("button", { name: "Close", exact: true }).click();
  await warning.getByRole("button", { name: "Discard and close" }).click();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
});

test("the activity bar's add button prefills the deck from the current pane", async ({
  page,
  request,
}) => {
  const deckList = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the add-context E2E deck.");
  }
  const deckName = `Add context deck ${Date.now()}`;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(created.ok()).toBeTruthy();
  const deck = (await created.json()) as { deck_id: string };

  await page.goto("/");
  const add = page.getByTestId("add-note-shortcut");

  // A pane with no defined context warns instead of opening the editor.
  await add.click();
  await expect(page.getByTestId("status-hint")).toContainText(
    "Cannot add a note",
  );
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // The Decks pane with no deck selected starts a note with no deck.
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await add.click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expect(notes.getByLabel("Note deck")).toHaveValue("");

  // Close returns to the Overview; selecting a deck then prefills it.
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await add.click();
  await expect(
    page.getByTestId("notes-panel").getByLabel("Note deck"),
  ).toHaveValue(deck.deck_id);
});

test("a pane detaches into its own window", async ({ page }) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Statistics", exact: true })
    .click();
  await expect(page.getByTestId("statistics-panel")).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(/popout\.html/);
  await expect(popup.locator("body")).toContainText("Statistics", {
    timeout: 15_000,
  });
});

test("the activity bar opens, switches, and closes the primary sidebar", async ({
  page,
}) => {
  await page.goto("/");
  const activityBar = page.getByTestId("activity-bar");
  const sidebar = page.getByTestId("contextual-sidebar");

  await expect(sidebar).toBeVisible();
  await activityBar
    .getByRole("button", { name: "Statistics", exact: true })
    .click();
  await expect(sidebar).toBeVisible();
  await expect(
    sidebar.getByRole("heading", { name: "Statistics", exact: true }),
  ).toBeVisible();
  await expect(activityBar.locator('[aria-current="page"]')).toHaveCount(1);

  await activityBar.getByRole("button", { name: "Planner" }).click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("heading", { name: "Planner" })).toBeVisible();
  await expect(
    activityBar.getByRole("button", { name: "Planner" }),
  ).toHaveAttribute("aria-current", "page");

  await activityBar.getByRole("button", { name: "Planner" }).click();
  await expect(sidebar).toBeHidden();
  await expect(activityBar.locator('[aria-current="page"]')).toHaveCount(0);
  await expect(
    activityBar.getByRole("button", { name: "Planner" }),
  ).toHaveAttribute("aria-expanded", "false");

  await activityBar.getByRole("button", { name: "Planner" }).click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("heading", { name: "Planner" })).toBeVisible();
  await expect(
    activityBar.getByRole("button", { name: "Planner" }),
  ).toHaveAttribute("aria-current", "page");

  // The Note Editor shortcut is current while the Notes pane is the active one.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await expect(page.getByTestId("notes-shortcut")).toHaveAttribute(
    "aria-current",
    "page",
  );

  await activityBar
    .getByRole("button", { name: "Statistics", exact: true })
    .click();
  await expect(page.getByTestId("statistics-panel")).toBeVisible();
  await expect(page.getByTestId("notes-shortcut")).not.toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("the primary sidebar can be resized and remembers the width", async ({
  page,
}) => {
  await page.goto("/");
  const sidebar = page.getByTestId("contextual-sidebar");
  const resizer = page.getByTestId("sidebar-resizer");
  await expect(sidebar).toBeVisible();
  await expect(resizer).toBeVisible();

  const before = await sidebar.boundingBox();
  const handle = await resizer.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();

  const startX = handle!.x + handle!.width / 2;
  const startY = handle!.y + handle!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 80, startY, { steps: 5 });
  await page.mouse.up();

  const after = await sidebar.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 40);

  await page.reload();
  const reloaded = await page.getByTestId("contextual-sidebar").boundingBox();
  expect(reloaded!.width).toBeGreaterThan(before!.width + 40);
});

test("the decks activity shows a collapsible deck tree", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`${API}/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parentName = `Tree parent ${suffix}`;
  const childName = `Tree child ${suffix}`;
  const parentResponse = await request.post(`${API}/v1/decks`, {
    data: { name: parentName, preset_id: presetId },
  });
  expect(parentResponse.ok()).toBeTruthy();
  const parent = (await parentResponse.json()) as { deck_id: string };
  const childResponse = await request.post(`${API}/v1/decks`, {
    data: { name: childName, preset_id: presetId, parent_id: parent.deck_id },
  });
  expect(childResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByTestId("deck-table-header")).toBeVisible();
  await expect(
    sidebar.getByTestId("deck-table-header").getByText("Decks", { exact: true }),
  ).toBeVisible();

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

test("pinned decks live in a collapsed section that cycles states", async ({
  page,
  request,
}) => {
  const deckListResponse = await request.get(`${API}/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const names = [0, 1, 2, 3].map((index) => `Pinned ${suffix} ${index}`);
  for (const name of names) {
    const response = await request.post(`${API}/v1/decks`, {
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
  const pinned = sidebar.getByTestId("pinned-decks");
  const toggle = pinned.getByTestId("pinned-decks-toggle");
  await expect(pinned).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(pinned).toContainText("Pin a deck from its ⋯ menu");

  for (const name of names) {
    await sidebar
      .getByRole("button", { name: `Deck actions for ${name}` })
      .click();
    await sidebar.getByRole("menuitem", { name: "Pin deck" }).click();
  }

  // The section stays collapsed until the title is clicked.
  await expect(pinned.locator("[data-pinned-deck]")).toHaveCount(0);

  // Collapsed → compact shows the first three pins and a more… row.
  await toggle.click();
  await expect(pinned.locator("[data-pinned-deck]")).toHaveCount(3);
  await expect(pinned.getByTestId("pinned-decks-more")).toBeVisible();
  await expect(
    pinned.locator(`[data-pinned-deck]`).first(),
  ).toContainText(names[0]!);

  // more… expands to every pin.
  await pinned.getByTestId("pinned-decks-more").click();
  await expect(pinned.locator("[data-pinned-deck]")).toHaveCount(4);
  await expect(pinned.getByTestId("pinned-decks-more")).toHaveCount(0);

  // The full state is the last saved state and survives a reload; the Decks
  // activity is restored with it, so the sidebar is already open.
  await page.reload();
  const reloaded = page.getByTestId("pinned-decks");
  await expect(reloaded.locator("[data-pinned-deck]")).toHaveCount(4);

  // Clicking the title again collapses it.
  await reloaded.getByTestId("pinned-decks-toggle").click();
  await expect(reloaded.locator("[data-pinned-deck]")).toHaveCount(0);

  // Unpinning from the pinned row leaves the rest in place.
  await reloaded.getByTestId("pinned-decks-toggle").click();
  await reloaded.getByRole("button", { name: `Unpin ${names[0]}` }).click();
  await expect(reloaded.locator("[data-pinned-deck]")).toHaveCount(3);

  // The deck name's tooltip carries the full path.
  await expect(
    reloaded.getByRole("button", { name: names[1], exact: true }),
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
  expect(minimum!.width).toBeGreaterThanOrEqual(210);
  expect(minimum!.width).toBeLessThan(260);

  // 284px: Due and New fit, Learn does not.
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(header.getByText("Due", { exact: true })).toBeVisible();
  await expect(header.getByText("New", { exact: true })).toBeVisible();
  await expect(header.getByText("Learn", { exact: true })).toHaveCount(0);

  // Wide enough again: Learn returns.
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(header.getByText("Learn", { exact: true })).toBeVisible();
});

test("the command box is centred in the header", async ({ page }) => {
  await page.goto("/");
  const header = page.locator("header").first();
  const command = page.getByRole("button", { name: /Commands/ });
  await expect(command).toBeVisible();
  await expect
    .poll(async () => {
      const buttonBox = await command.boundingBox();
      const headerBox = await header.boundingBox();
      if (!buttonBox || !headerBox) {
        return Number.POSITIVE_INFINITY;
      }
      const buttonCentre = buttonBox.x + buttonBox.width / 2;
      const headerCentre = headerBox.x + headerBox.width / 2;
      return Math.abs(buttonCentre - headerCentre);
    })
    .toBeLessThan(2);
});

test("hovering a deck row marks its first-level deck too", async ({
  page,
  request,
}) => {
  const deckList = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parentName = `Hover parent ${suffix}`;
  const childName = `Hover child ${suffix}`;
  const parent = (await (
    await request.post(`${API}/v1/decks`, {
      data: { name: parentName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };
  const child = (await (
    await request.post(`${API}/v1/decks`, {
      data: { name: childName, preset_id: presetId, parent_id: parent.deck_id },
    })
  ).json()) as { deck_id: string };

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: `Expand ${parentName}` }).click();

  const parentRow = sidebar.locator(`[data-deck-row="${parent.deck_id}"]`);
  const childRow = sidebar.locator(`[data-deck-row="${child.deck_id}"]`);
  const otherRow = sidebar.locator('[data-deck-name="Default"]');
  await expect(childRow).toBeVisible();
  await expect(otherRow).toBeVisible();

  const background = (row: typeof parentRow) =>
    row.evaluate((element) => getComputedStyle(element).backgroundColor);
  const resting = await background(otherRow);

  // Hovering the subdeck marks both it and the first-level deck it belongs to.
  await childRow.hover();
  const marked = await background(childRow);
  expect(marked).not.toBe(resting);
  expect(await background(parentRow)).toBe(marked);

  // Moving to the first-level deck keeps the same dark treatment.
  await parentRow.hover();
  expect(await background(parentRow)).toBe(marked);
  expect(await background(childRow)).toBe(resting);
});

test("deck expansion survives activity changes and reloads", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = decks[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const parentName = `Expansion parent ${suffix}`;
  const childName = `Expansion child ${suffix}`;
  const parent = (await (
    await request.post(`${API}/v1/decks`, {
      data: { name: parentName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };
  await request.post(`${API}/v1/decks`, {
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
  const deckListResponse = await request.get(`${API}/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parentName = `Drag parent ${suffix}`;
  const childName = `Drag child ${suffix}`;
  const parentResponse = await request.post(`${API}/v1/decks`, {
    data: { name: parentName, preset_id: presetId },
  });
  expect(parentResponse.ok()).toBeTruthy();
  const childResponse = await request.post(`${API}/v1/decks`, {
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
    .getByRole("menuitemcheckbox", { name: /Organize deck/ })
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
  const deckListResponse = await request.get(`${API}/v1/decks`);
  expect(deckListResponse.ok()).toBeTruthy();
  const deckList = (await deckListResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();

  const suffix = Date.now();
  const parent = (await (
    await request.post(`${API}/v1/decks`, {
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
        await request.post(`${API}/v1/decks`, {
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
  await page.getByRole("menuitemcheckbox", { name: /Organize deck/ }).click();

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
        await request.get(`${API}/v1/decks`)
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
  const deckList = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const first = (await (
    await request.post(`${API}/v1/decks`, {
      data: { name: `Select A ${suffix}`, preset_id: presetId },
    })
  ).json()) as { deck_id: string; name: string };
  const second = (await (
    await request.post(`${API}/v1/decks`, {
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
  await page.getByRole("menuitemcheckbox", { name: /Organize deck/ }).click();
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
  const deckList = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  expect(presetId).toBeTruthy();
  const suffix = Date.now();
  const parentName = `Grab parent ${suffix}`;
  const childName = `Grab child ${suffix}`;
  const parent = (await (
    await request.post(`${API}/v1/decks`, {
      data: { name: parentName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };
  const child = (await (
    await request.post(`${API}/v1/decks`, {
      data: { name: childName, preset_id: presetId },
    })
  ).json()) as { deck_id: string };

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Organize deck/ }).click();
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
    const list = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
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
  const deckListResponse = await request.get(`${API}/v1/decks`);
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
    const response = await request.post(`${API}/v1/decks`, {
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
    .getByRole("menuitemcheckbox", { name: /Organize deck/ })
    .click();

  await sidebar
    .getByText(cName, { exact: true })
    .dragTo(page.getByTestId(`deck-insert-before-${bId}`));

  await expect
    .poll(async () => {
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
    })
    .toBe(true);
});

test("the header toggles both sidebars and the secondary sidebar resizes", async ({
  page,
}) => {
  await page.goto("/");
  const primary = page.getByTestId("contextual-sidebar");
  const secondary = page.getByTestId("secondary-sidebar");
  const primaryToggle = page.getByRole("button", {
    name: "Toggle primary sidebar",
  });
  const secondaryToggle = page.getByRole("button", {
    name: "Toggle secondary sidebar",
  });

  await expect(primary).toBeVisible();
  await expect(secondary).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Notifications (coming soon)" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Help (coming soon)" }),
  ).toBeDisabled();

  await expect(primaryToggle).toHaveAttribute("aria-pressed", "true");
  await primaryToggle.click();
  await expect(primary).toBeHidden();
  await expect(primaryToggle).toHaveAttribute("aria-pressed", "false");
  await primaryToggle.click();
  await expect(primary).toBeVisible();

  await secondaryToggle.click();
  await expect(secondary).toBeVisible();
  await expect(
    secondary.getByRole("button", { name: "Chat history" }),
  ).toBeVisible();

  const before = await secondary.boundingBox();
  const resizer = page.getByTestId("secondary-sidebar-resizer");
  const handle = await resizer.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();

  const startX = handle!.x + handle!.width / 2;
  const startY = handle!.y + handle!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 60, startY, { steps: 5 });
  await page.mouse.up();

  const after = await secondary.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 30);

  await page.reload();
  const reloaded = page.getByTestId("secondary-sidebar");
  await expect(reloaded).toBeVisible();
  const reloadedBox = await reloaded.boundingBox();
  expect(reloadedBox!.width).toBeGreaterThan(before!.width + 30);
});

test("a basic note can be authored and deleted from the library", async ({ page }) => {
  const front = `Playwright question ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  const notesPanel = page.getByTestId("notes-panel");

  await notesPanel.getByRole("button", { name: "New", exact: true }).first().click();
  await notesPanel.getByLabel("Note deck").selectOption({ label: "Default" });
  await notesPanel.getByRole("textbox", { name: /front/i }).fill(front);
  await notesPanel.getByRole("textbox", { name: /back/i }).fill("Playwright answer");
  const preview = notesPanel.getByRole("complementary", { name: "Note preview" });
  await expect(preview.getByText(front)).toBeVisible();
  await notesPanel.getByRole("button", { name: "Save" }).click();
  await expect(notesPanel.getByLabel("Note type")).toBeEnabled();
  await expect(preview.getByText(front)).toBeVisible();

  await notesPanel.getByRole("button", { name: "Delete note" }).click();
  await notesPanel.getByRole("button", { name: "Confirm delete note" }).click();
  await expect(notesPanel.getByText(front)).toHaveCount(0);
});

test("creating a note requires an explicit deck", async ({ page }) => {
  const front = `Explicit deck note ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).first().click();
  const create = notes.getByRole("button", { name: "Save" });
  await expect(notes.getByLabel("Note deck")).toHaveValue("");
  await expect(create).toBeEnabled();
  await create.click();
  await expect(notes.getByText("Choose a deck before saving.")).toBeVisible();

  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await expect(create).toBeEnabled();
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("A");
  await create.click();
  await expect(
    notes.getByRole("complementary", { name: "Note preview" }).getByText(front),
  ).toBeVisible();
});

test("a deck row highlights without opening notes and its cog opens deck options", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  const header = sidebar.getByTestId("deck-table-header");
  await expect(header.getByText("Decks", { exact: true })).toBeVisible();
  await expect(header.getByText("New", { exact: true })).toBeVisible();
  await expect(header.getByText("Learn", { exact: true })).toBeVisible();
  await expect(header.getByText("Due", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Deck options" }).click();
  const headerMenu = sidebar.getByRole("menu");
  const headerItems = await headerMenu
    .locator('[role="menuitem"], [role="menuitemcheckbox"]')
    .allTextContents();
  expect(headerItems[0]).toContain("New deck");
  expect(headerItems[1]).toContain("Organize deck");
  await header.dispatchEvent("pointerdown");
  await expect(headerMenu).toHaveCount(0);

  const defaultRow = sidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: "Default", exact: true }),
  });
  await defaultRow.hover();
  await defaultRow.getByRole("button", { name: "Deck actions for Default" }).click();
  const menu = sidebar.getByRole("menu", { name: "Actions for Default" });
  for (const item of [
    "Rename",
    "Options",
    "Export",
    "Import",
    "Delete",
    "Reset deck",
  ]) {
    await expect(menu.getByRole("menuitem", { name: item })).toBeVisible();
  }

  await menu.getByRole("menuitem", { name: "Options" }).click();
  const options = page.getByTestId("deck-options-panel");
  await expect(options).toBeVisible();
  await expect(options.getByRole("heading", { name: "Options for Default" })).toBeVisible();
  await expect(options.getByLabel("Preset", { exact: true })).toBeVisible();
  const newPerDay = options.getByLabel("New cards/day");
  await newPerDay.fill("25");
  await options.getByRole("button", { name: "Save", exact: true }).click();
  await expect(options.getByText(/Saved/)).toBeVisible();
  await expect(newPerDay).toHaveValue("25");
  await newPerDay.fill("20");
  await options.getByRole("button", { name: "Save", exact: true }).click();
  await expect(newPerDay).toHaveValue("20");

  await page.reload();
  const reloadedSidebar = page.getByTestId("contextual-sidebar");
  await reloadedSidebar.getByRole("button", { name: "Default", exact: true }).click();
  const reloadedRow = reloadedSidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: "Default", exact: true }),
  });
  await expect(
    reloadedRow.getByRole("button", { name: "Default", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(page.locator(".dv-tab", { hasText: "Notes" })).toHaveCount(0);
});

test("the rename deck dialog edits the deck name", async ({ page }) => {
  const original = `Rename me ${Date.now()}`;
  const renamed = `${original} renamed`;

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await sidebar.getByRole("menuitem", { name: "New deck" }).click();
  const create = page.getByRole("dialog", { name: "Create Deck" });
  await create.getByLabel("New deck name:").fill(original);
  await create.getByRole("button", { name: "OK" }).click();

  const row = sidebar.locator("[data-deck-row]").filter({
    has: page.getByRole("button", { name: original, exact: true }),
  });
  await row.hover();
  await row.getByRole("button", { name: `Deck actions for ${original}` }).click();
  await sidebar
    .getByRole("menu", { name: `Actions for ${original}` })
    .getByRole("menuitem", { name: "Rename" })
    .click();

  const dialog = page.getByRole("dialog", { name: "Rename Deck" });
  const input = dialog.getByLabel("Deck name:");
  await expect(input).toHaveValue(original);
  await input.fill(renamed);
  await dialog.getByRole("button", { name: "OK" }).click();

  await expect(
    sidebar.getByRole("button", { name: renamed, exact: true }),
  ).toBeVisible();
});

test("the decks header menu creates a deck path", async ({ page }) => {
  const deckName = `Menu deck ${Date.now()}`;

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await page.getByRole("button", { name: "Deck options" }).click();
  await sidebar.getByRole("menuitem", { name: "New deck" }).click();

  const dialog = page.getByRole("dialog", { name: "Create Deck" });
  await expect(dialog).toBeVisible();
  const input = dialog.getByLabel("New deck name:");
  await input.fill(deckName);
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(
    sidebar.getByRole("button", { name: deckName, exact: true }),
  ).toBeVisible();

  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  await page.getByRole("button", { name: "Deck options" }).click();
  await sidebar.getByRole("menuitem", { name: "New deck" }).click();
  const subdeckDialog = page.getByRole("dialog", { name: "Create Deck" });
  const subdeckInput = subdeckDialog.getByLabel("New deck name:");
  await expect(subdeckInput).toHaveAttribute("placeholder", `${deckName}::`);
  await subdeckInput.press("Tab");
  await expect(subdeckInput).toHaveValue(`${deckName}::`);
  await subdeckInput.pressSequentially("Child");
  await subdeckDialog.getByRole("button", { name: "OK" }).click();
  await sidebar.getByRole("button", { name: `Expand ${deckName}` }).click();
  await expect(
    sidebar.getByRole("button", { name: "Child", exact: true }),
  ).toBeVisible();
});

test("clicking a deck scopes the overview and Study Now reviews it", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`${API}/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the summary E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Summary deck ${suffix}`;
  const front = `Summary question ${suffix}`;
  const deckResponse = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Summary answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();

  const panel = page.getByTestId("overview-panel");
  await expect(panel).toBeVisible();
  const summary = page.getByTestId("overview-summary");
  await expect(summary.getByRole("heading", { name: deckName })).toBeVisible();
  await expect(summary.getByText("Total:", { exact: true })).toBeVisible();
  await expect(summary.getByText("Unseen:", { exact: true })).toBeVisible();
  const studyNow = panel.getByRole("button", { name: "Study Now" });
  await expect(studyNow).toBeEnabled();
  await studyNow.click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByText(front)).toBeVisible();
  // Space reveals the answer from the question side, like the Show answer button.
  await expect(
    review.getByRole("button", { name: "Show answer", exact: true }),
  ).toBeVisible();
  await page.keyboard.press(" ");
  await expect(review.getByText("Summary answer", { exact: true })).toBeVisible();

  // The activity bar's add button prefills the reviewed card's deck.
  await expect(review).toHaveAttribute("data-card-deck", deck.deck_id);
  await page.getByTestId("add-note-shortcut").click();
  await expect(
    page.getByTestId("notes-panel").getByLabel("Note deck"),
  ).toHaveValue(deck.deck_id);
});

test("a scoped session can be started and reviewed", async ({ page }) => {
  const suffix = Date.now();
  const deckName = `E2E deck ${suffix}`;
  const question = `E2E question ${suffix}`;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  const notesPanel = page.getByTestId("notes-panel");

  await notesPanel.getByRole("button", { name: "New deck" }).click();
  const notesNewDeck = notesPanel.getByRole("dialog", { name: "New deck" });
  await notesNewDeck.getByLabel("New deck name").fill(deckName);
  await notesNewDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(notesPanel.getByLabel("Note deck")).toContainText(deckName);

  await notesPanel.getByRole("button", { name: "New", exact: true }).first().click();
  await notesPanel.getByLabel("Note deck").selectOption({ label: deckName });
  await notesPanel.getByRole("textbox", { name: /front/i }).fill(question);
  await notesPanel.getByRole("textbox", { name: /back/i }).fill("Session answer");
  await notesPanel.getByRole("button", { name: "Save" }).click();
  await expect(
    notesPanel.getByRole("complementary", { name: "Note preview" }).getByText(question),
  ).toBeVisible();

  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  await expect(page.getByTestId("browser-panel")).toBeVisible();

  const browserPanel = page.getByTestId("browser-panel");
  await browserPanel.getByLabel("Scope deck").selectOption({ label: deckName });
  await browserPanel.getByLabel("Randomization mode").selectOption("off");
  await browserPanel.getByRole("button", { name: "Start set" }).click();

  // Starting a session moves the central pane to Review.
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await expect(page.getByText(question)).toBeVisible();
  const reviewPanel = page.getByTestId("review-panel");
  const statsToggle = reviewPanel.getByRole("button", { name: "Stats" });
  await expect(statsToggle).toHaveAttribute("aria-pressed", "false");
  await expect(reviewPanel.getByText("Preview", { exact: true })).toHaveCount(0);
  await statsToggle.click();
  await expect(statsToggle).toHaveAttribute("aria-pressed", "true");
  await expect(reviewPanel.getByText("Preview", { exact: true })).toBeVisible();
  await statsToggle.click();
  await expect(statsToggle).toHaveAttribute("aria-pressed", "false");
  await expect(reviewPanel.getByText("Preview", { exact: true })).toHaveCount(0);
  await statsToggle.click();
  await expect(reviewPanel.getByText("Preview", { exact: true })).toBeVisible();
  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await expect(page.getByText("Session answer")).toBeVisible();
  await page.getByRole("button", { name: /Good/ }).click();
  await expect(
    reviewPanel.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
  await expect(page.getByText(question)).toHaveCount(0);
});

test("a multiple-choice card is shuffled, answered, and rated", async ({ page }) => {
  const suffix = Date.now();
  const deckName = `MC deck ${suffix}`;
  const prompt = `MC prompt ${suffix}`;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  const notesPanel = page.getByTestId("notes-panel");

  await notesPanel.getByRole("button", { name: "New deck" }).click();
  const notesNewDeck = notesPanel.getByRole("dialog", { name: "New deck" });
  await notesNewDeck.getByLabel("New deck name").fill(deckName);
  await notesNewDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(notesPanel.getByLabel("Note deck")).toContainText(deckName);

  await notesPanel.getByRole("button", { name: "New", exact: true }).first().click();
  await notesPanel.getByRole("button", { name: "Note type" }).click();
  const typePicker = notesPanel.getByRole("dialog", { name: "Choose Note Type" });
  await typePicker.getByRole("option", { name: /^Multiple Choice/ }).click();
  await typePicker.getByRole("button", { name: "Choose", exact: true }).click();
  await notesPanel.getByLabel("Note deck").selectOption({ label: deckName });
  await notesPanel.getByRole("textbox", { name: "front" }).fill(prompt);
  await notesPanel.getByRole("textbox", { name: "choice_1" }).fill("Correct answer");
  await notesPanel.getByRole("textbox", { name: "choice_2" }).fill("Wrong answer");
  await notesPanel.getByLabel("Mark choice A correct").check();
  await notesPanel.getByRole("button", { name: "Save" }).click();
  await expect(
    notesPanel
      .getByRole("complementary", { name: "Note preview" })
      .getByText(prompt)
      .first(),
  ).toBeVisible();

  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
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

  const reviewPanel = page.getByTestId("review-panel");
  await expect(reviewPanel).toBeVisible();
  await expect(reviewPanel.getByText(prompt)).toBeVisible();
  await reviewPanel.getByRole("radio", { name: /Correct answer/ }).check();
  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await expect(reviewPanel.getByText("Correct", { exact: true })).toBeVisible();
  await reviewPanel.getByRole("button", { name: /Good/ }).click();
  await expect(
    reviewPanel.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
  await expect(reviewPanel.getByText(prompt)).toHaveCount(0);
});

test("the settings panel edits real settings", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Study calendar" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Presets", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Priority labels" })).toBeVisible();
});

test("the weighted panel validates an empty deck scope", async ({ page, request }) => {
  const decksResponse = await request.get(`${API}/v1/decks`);
  const decks = (await decksResponse.json()) as Array<{ preset_id: string }>;
  const presetId = decks[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the weighted E2E deck.");
  }
  const deckName = `Weighted deck ${Date.now()}`;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByRole("button", { name: "Weighted review", exact: true }).click();
  const panel = page.getByTestId("weighted-panel");
  await expect(panel).toBeVisible();
  await panel.getByLabel(`Include ${deckName}`).check();
  await panel.getByLabel("Target cards").fill("1");
  await panel.getByRole("button", { name: "Start weighted session" }).click();
  await expect(panel.getByRole("alert")).toContainText("No due cards");
});

test("a filtered session includes new cards and can be reviewed", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`${API}/v1/decks`);
  const decks = (await decksResponse.json()) as Array<{ preset_id: string }>;
  const presetId = decks[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the filtered E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Filtered deck ${suffix}`;
  const prompt = `Filtered question ${suffix}`;
  const deckResponse = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front: prompt, back: "Filtered answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  const browserPanel = page.getByTestId("browser-panel");
  await browserPanel.getByLabel(/Filtered set/).check();
  await browserPanel.getByLabel("Include new cards").check();
  await browserPanel.getByLabel("Scope deck").selectOption({ label: deckName });
  await browserPanel.getByRole("button", { name: "Start set" }).click();

  const reviewPanel = page.getByTestId("review-panel");
  await expect(reviewPanel).toBeVisible();
  await expect(reviewPanel.getByText(prompt)).toBeVisible();
  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await expect(reviewPanel.getByText("Filtered answer")).toBeVisible();
  await reviewPanel.getByRole("button", { name: /Good/ }).click();
  await expect(
    reviewPanel.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
  await expect(reviewPanel.getByText(prompt)).toHaveCount(0);
});

test("an exam plan is created, replanned, and resolved when stale", async ({
  page,
  request,
}) => {  const decksResponse = await request.get(`${API}/v1/decks`);
  const decks = (await decksResponse.json()) as Array<{ preset_id: string }>;
  const presetId = decks[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the planning E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Plan deck ${suffix}`;
  const planLabel = `Plan ${suffix}`;
  const deckResponse = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  for (let index = 0; index < 3; index += 1) {
    const note = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: { front: `Plan card ${index} ${suffix}`, back: "A" },
      },
    });
    expect(note.ok()).toBeTruthy();
  }

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Planner" }).click();
  const planner = page.getByTestId("planner-panel");
  await expect(planner).toBeVisible();
  await planner.getByLabel(deckName).check();
  await planner.getByLabel("Label").fill(planLabel);
  await planner.getByLabel("Days available").fill("7");
  await planner.getByLabel("Blackout days").fill("2");
  await planner.getByRole("button", { name: "Create plan" }).click();
  await expect(planner.getByText(planLabel)).toBeVisible();
  await expect(planner.getByText(/Window .* · 7 day\(s\)/)).toBeVisible();
  await expect(planner.getByRole("heading", { name: "Version 1" })).toBeVisible();
  await expect(planner.getByText("Expected recall")).toBeVisible();
  await expect(
    planner.getByRole("button", { name: "Replan", exact: true }),
  ).toBeVisible();

  await planner.getByRole("button", { name: "Replan", exact: true }).click();
  await expect(planner.getByRole("heading", { name: "Version 2" })).toBeVisible();

  const session = await request.post(`${API}/v1/sessions`, {
    data: {
      filtered: true,
      scope: { deck_ids: [deck.deck_id], include_new: true },
      settings: { randomization_mode: "off" },
      seed: 21,
    },
  });
  expect(session.ok()).toBeTruthy();
  const state = (await session.json()) as {
    session: { session_id: string };
    items: Array<{ card_id: string }>;
  };
  const review = await request.post(`${API}/v1/reviews`, {
    data: {
      session_id: state.session.session_id,
      card_id: state.items[0]?.card_id,
      rating: 3,
    },
  });
  expect(review.ok()).toBeTruthy();

  await page.reload();
  await expect(planner.getByText("Plan needs a decision")).toBeVisible();
  await planner.getByRole("button", { name: "Continue with current plan" }).click();
  await expect(planner.getByText("Chosen: continue with the current plan.")).toBeVisible();
});

test("the planner syncs start date and days available", async ({ page, request }) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Planner" }).click();
  const planner = page.getByTestId("planner-panel");
  await expect(planner).toBeVisible();
  // Wait for settings and the initial window so later edits are not raced by it.
  await expect(planner.getByText(/Study timezone/)).toBeVisible();

  const targetInput = planner.getByLabel("Target date/time");
  const daysInput = planner.getByLabel("Days available");
  const startInput = planner.getByLabel("Start date");
  const blackoutInput = planner.getByLabel("Blackout days");
  await expect(startInput).not.toHaveValue("");

  await targetInput.fill("2027-06-15T09:00");
  const targetAt = await targetInput.evaluate((element) =>
    new Date((element as HTMLInputElement).value).toISOString(),
  );

  const preview10Response = await request.post(
    `${API}/v1/plans/window`,
    { data: { target_at: targetAt, available_days: 10 } },
  );
  expect(preview10Response.ok()).toBeTruthy();
  const preview10 = (await preview10Response.json()) as {
    target_day: string;
    start_day: string;
    available_days: number;
  };

  await expect(daysInput).toHaveAttribute("type", "number");
  await expect(blackoutInput).toHaveAttribute("type", "number");
  // The default window can already be 10 days; clear first so the fill is a change.
  await daysInput.fill("");
  const daysResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/v1/plans/window") &&
      (response.request().postData() ?? "").includes('"available_days":10'),
    { timeout: 15_000 },
  );
  await daysInput.fill("10");
  await daysResponse;
  await expect(startInput).toHaveValue(preview10.start_day);
  await expect(blackoutInput).toHaveAttribute("max", "9");
  await expect(
    planner.getByText(`Exam study day: ${preview10.target_day}`),
  ).toBeVisible();

  const preview3Response = await request.post(
    `${API}/v1/plans/window`,
    { data: { target_at: targetAt, available_days: 3 } },
  );
  expect(preview3Response.ok()).toBeTruthy();
  const preview3 = (await preview3Response.json()) as { start_day: string };

  const startResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/v1/plans/window") &&
      (response.request().postData() ?? "").includes(
        `"start_day":"${preview3.start_day}"`,
      ),
    { timeout: 15_000 },
  );
  await startInput.fill(preview3.start_day);
  await startResponse;
  await expect(daysInput).toHaveValue("3");
  await expect(blackoutInput).toHaveAttribute("max", "2");
});

test("import/export exports JSON and CSV and imports rows", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import / export", exact: true }).click();
  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();

  await panel.getByTestId("export-tab").click();
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(/format_version/);

  await panel.getByRole("button", { name: "Export CSV" }).click();
  await expect(panel.getByLabel("CSV payload")).toHaveValue(/note_guid/);

  await panel.getByTestId("import-tab").click();
  await panel.getByTestId("csv-file-input").setInputFiles({
    name: "rows.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("front,back\nTransfer import question,Answer\n"),
  });
  await expect(panel.getByTestId("import-preview")).toBeVisible();
  const importButton = panel.getByTestId("import-button");
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(panel.getByTestId("import-report")).toContainText("1 added");

  await panel.getByTestId("export-tab").click();
  await panel.getByTestId("export-json-scope").selectOption("search");
  await panel
    .getByTestId("export-json-search")
    .fill("Transfer import question");
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(
    /Transfer import question/,
  );

  await panel.getByTestId("export-csv-format").selectOption("simple");
  await panel.getByRole("button", { name: "Export CSV" }).click();
  await expect(panel.getByLabel("CSV payload")).toHaveValue(/^front,back/);
  await expect(panel.getByLabel("CSV payload")).not.toHaveValue(/note_guid/);
});

test("deck export opens the Transfer panel at the deck JSON scope", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks", exact: true })
    .click();
  const tree = page.getByRole("region", { name: "Decks" });
  await expect(tree).toBeVisible();
  await tree
    .getByRole("button", { name: /Deck actions for / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Export", exact: true }).click();

  const panel = page.getByTestId("transfer-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("export-tab")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(panel.getByTestId("export-json-scope")).toHaveValue("deck");
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(/"kind": "deck"/);

  await panel.getByTestId("export-json-scope").selectOption("deck_subtrees");
  await panel.getByRole("button", { name: "Export JSON" }).click();
  await expect(panel.getByLabel("JSON payload")).toHaveValue(
    /"include_subdecks": true/,
  );
});

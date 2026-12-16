import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { dismissReviewSummary } from "./support/review";
import { raiseDailyLimits } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


// The Browser editor open flag is a shared account setting; a previous spec may
// have left the pane open, which hides the Browse selection bar.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

// Specs share one temporary library and session state; a previous spec can
// leave an active set behind, which makes Study Now refuse silently.
async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
  if (active?.session?.status === "active") {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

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

test("the assistant searches the web through DeepSeek V4.1 Flash", async ({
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
  await expect(model).toHaveValue("deepseek-flash");
  await expect(model.locator("option")).toHaveCount(1);
  await expect(secondary.getByText("ignores web search", { exact: false })).toHaveCount(0);

  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Find the FSRS paper on the web");
  await secondary.getByRole("button", { name: "Send message" }).click();

  await expect(
    secondary.getByLabel("Assistant conversation"),
  ).toContainText("I searched the web and found the FSRS paper.");
  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.model).toBe("deepseek-flash");
  expect(bodies[0]?.tools).toContainEqual({ type: "deepseek_web_search" });
  expect(bodies[0]?.tools).toContainEqual({ type: "deepseek_read_url" });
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

test("the review card opens the assistant with its context", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the assistant context E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Context deck ${suffix}`;
  const front = `Context question ${suffix}`;
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Context preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const contextPreset = (await presetResponse.json()) as {
    preset_id: string;
  };
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: contextPreset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Context answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  const bodies: Array<{
    messages?: Array<{ role: string; content: string }>;
  }> = [];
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
    bodies.push(
      route.request().postDataJSON() as {
        messages?: Array<{ role: string; content: string }>;
      },
    );
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "msg_context",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [{ type: "text", text: "This card is explained." }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    });
  });

  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "anthropic");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.anthropic.v1",
      "sk-ant-test-context",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
  });
  await page.reload();

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Card actions" }).click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await actions.getByRole("button", { name: "Assistant", exact: true }).click();
  await actions.getByRole("button", { name: "Explain this card" }).click();

  const secondary = page.getByTestId("secondary-sidebar");
  await expect(secondary).toBeVisible();
  const pending = secondary.getByTestId("assistant-pending-context");
  await expect(pending).toBeVisible();
  await expect(pending).toContainText("Current card:");
  const composer = secondary.getByRole("textbox", {
    name: "Message the assistant",
  });
  await expect(composer).toHaveValue(/Explain this card/);

  await secondary.getByRole("button", { name: "Send message" }).click();
  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("This card is explained."),
  ).toBeVisible();
  await expect(
    conversation.getByTestId("assistant-turn-context"),
  ).toBeVisible();

  const sent = bodies.at(-1)?.messages?.at(-1)?.content ?? "";
  expect(sent).toContain("--- Attached context: current card ---");
  expect(sent).toContain(`front: ${front}`);
});

test("the assistant reads the card on screen on demand", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `On-demand deck ${suffix}`;
  const front = `On-demand question ${suffix}`;
  const back = `On-demand answer ${suffix}`;
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `On-demand preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const preset = (await presetResponse.json()) as { preset_id: string };
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: preset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  let calls = 0;
  const bodies: Array<{
    tools?: Array<{ name?: string; type?: string }>;
    messages?: unknown;
  }> = [];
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
    bodies.push(
      route.request().postDataJSON() as {
        tools?: Array<{ name?: string; type?: string }>;
        messages?: unknown;
      },
    );
    calls += 1;
    const content =
      calls === 1
        ? [
            {
              type: "tool_use",
              id: "toolu_card",
              name: "get_current_card",
              input: {},
            },
          ]
        : [
            {
              type: "text",
              text: "The question asks about this card.",
            },
          ];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_card_${calls}`,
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
  await page.evaluate(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "anthropic");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.anthropic.v1",
      "sk-ant-test-on-demand",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
  });
  await page.reload();

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  const composer = secondary.getByRole("textbox", {
    name: "Message the assistant",
  });
  await composer.fill("Explain the question on this card.");
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("The question asks about this card."),
  ).toBeVisible();
  const receipts = conversation.getByText("Library lookups (1)");
  await expect(receipts).toBeVisible();
  await receipts.click();
  await expect(conversation.getByText(/Read the current card/)).toBeVisible();

  const firstRequest = bodies[0];
  expect(
    firstRequest?.tools?.some((tool) => tool.name === "get_current_card"),
  ).toBe(true);
  const toolRequest = JSON.stringify(bodies[1]);
  expect(toolRequest).toContain(front);
  expect(toolRequest).toContain(back);
});

test("library access off hides the on-screen card tool", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `No-access deck ${suffix}`;
  const front = `No-access question ${suffix}`;
  const back = `No-access answer ${suffix}`;
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `No-access preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const preset = (await presetResponse.json()) as { preset_id: string };
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: preset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  const bodies: Array<{ tools?: Array<{ name?: string; type?: string }> }> = [];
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
    bodies.push(
      route.request().postDataJSON() as {
        tools?: Array<{ name?: string; type?: string }>;
      },
    );
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "msg_no_access",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [
          { type: "text", text: "Enable Library access to include the card." },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    });
  });

  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "anthropic");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.anthropic.v1",
      "sk-ant-test-no-access",
    );
    localStorage.removeItem("fsrs-cards.assistant.library-read.anthropic.v1");
  });
  await page.reload();

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);
  await expect(page.getByTestId("review-panel").getByText(front)).toBeVisible();

  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Explain the question on this card.");
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("Enable Library access to include the card."),
  ).toBeVisible();
  const sentBody = JSON.stringify(bodies[0]);
  expect(sentBody).not.toContain("get_current_card");
  expect(sentBody).not.toContain(front);
  expect(sentBody).not.toContain(back);
});

test("the on-screen card tool reports when Review has no card", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const bodies: Array<{ messages?: unknown }> = [];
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
    bodies.push(
      route.request().postDataJSON() as { messages?: unknown },
    );
    calls += 1;
    const content =
      calls === 1
        ? [
            {
              type: "tool_use",
              id: "toolu_nocard",
              name: "get_current_card",
              input: {},
            },
          ]
        : [{ type: "text", text: "No card is open in Review." }];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_nocard_${calls}`,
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
  await page.evaluate(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "anthropic");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.anthropic.v1",
      "sk-ant-test-nocard",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
  });
  await page.reload();

  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Explain this card.");
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("No card is open in Review."),
  ).toBeVisible();
  await expect(conversation.getByText("Library lookups (1)")).toBeVisible();
  expect(JSON.stringify(bodies[1])).toContain("No card is open in Review");
});

test("the assistant reads the note open in Notes and drafts an AI Note update", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Editor deck ${suffix}`;
  const front = `Editor question ${suffix}`;
  const back = `Editor answer ${suffix}`;
  const aiNote = `Appended explanation ${suffix}`;
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Editor preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const preset = (await presetResponse.json()) as { preset_id: string };
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: preset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic_user_ai_note",
      deck_id: deck.deck_id,
      fields: { front, back },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();
  const note = (await noteResponse.json()) as { note_id: string };

  let calls = 0;
  const bodies: Array<{
    tools?: Array<{ name?: string; type?: string }>;
    messages?: unknown;
  }> = [];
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
    bodies.push(
      route.request().postDataJSON() as {
        tools?: Array<{ name?: string; type?: string }>;
        messages?: unknown;
      },
    );
    calls += 1;
    const content =
      calls === 1
        ? [
            {
              type: "tool_use",
              id: "toolu_edit",
              name: "get_editing_note",
              input: {},
            },
          ]
        : calls === 2
          ? [
              {
                type: "tool_use",
                id: "toolu_update",
                name: "propose_updates",
                input: {
                  items: [
                    {
                      note_id: note.note_id,
                      fields: { "AI Note": aiNote },
                      reason: "Append the explanation to the AI Note field.",
                    },
                  ],
                },
              },
            ]
          : [
              {
                type: "text",
                text: "Drafted the AI Note update in the AI Inbox.",
              },
            ];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_edit_${calls}`,
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content,
        stop_reason: calls === 1 || calls === 2 ? "tool_use" : "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    });
  });

  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "anthropic");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.anthropic.v1",
      "sk-ant-test-editor",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.propose.anthropic.v1",
      "on",
    );
  });
  await page.reload();

  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${suffix}`);
  await search.press("Enter");
  const row = browse.locator("tbody tr", { hasText: front });
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Card actions" });
  await menu.getByRole("menuitem", { name: "Edit in Notes panel" }).click();

  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expectFieldValue(notes.getByRole("textbox", { name: /front/i }), front);

  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill(`Append this explanation to the AI Note field: ${aiNote}`);
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("Drafted the AI Note update in the AI Inbox."),
  ).toBeVisible();

  const readRequest = JSON.stringify(bodies[1]);
  expect(readRequest).toContain("get_editing_note");
  expect(readRequest).toContain("AI Note");
  expect(readRequest).toContain("basic_user_ai_note");
  expect(readRequest).toContain("dirty");
  const updateRequest = JSON.stringify(bodies[2]);
  expect(updateRequest).toContain("propose_updates");
  expect(updateRequest).toContain(aiNote);

  const proposals = (await (await request.get(
    `/v1/assistant/proposals?status=pending`,
  )).json()) as unknown;
  expect(JSON.stringify(proposals)).toContain(aiNote);
});


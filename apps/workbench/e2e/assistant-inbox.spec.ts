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

test("the assistant rewrites a card through the AI Inbox", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Rewrite preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const preset = (await presetResponse.json()) as { preset_id: string };
  const deckName = `Rewrite deck ${suffix}`;
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: preset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const front = `Rewrite question ${suffix}`;
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Original answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();
  const note = (await noteResponse.json()) as {
    note_id: string;
    cards: Array<{ due: string }>;
  };
  const dueBefore = note.cards[0]?.due;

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
              id: "toolu_rewrite",
              name: "propose_updates",
              input: {
                title: `Clearer ${suffix}`,
                items: [
                  {
                    note_id: note.note_id,
                    fields: { front: `Clearer question ${suffix}` },
                    reason: "clearer wording",
                  },
                ],
              },
            },
          ]
        : [{ type: "text", text: "I added a rewrite to the AI Inbox." }];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_rewrite_${calls}`,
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
      "sk-ant-test-rewrite",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
    localStorage.setItem("fsrs-cards.assistant.propose.anthropic.v1", "on");
  });
  await page.reload();

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await page
    .getByTestId("overview-panel")
    .getByRole("button", { name: "Study Now" })
    .click();
  await dismissReviewSummary(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Card actions" }).click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await actions.getByRole("button", { name: "Assistant", exact: true }).click();
  await actions.getByRole("button", { name: "Rewrite for clarity" }).click();

  const secondary = page.getByTestId("secondary-sidebar");
  await secondary.getByRole("button", { name: "Send message" }).click();
  await expect(
    secondary.getByText("I added a rewrite to the AI Inbox."),
  ).toBeVisible();
  const conversation = secondary.getByLabel("Assistant conversation");
  await conversation.getByText("Assistant actions (1)").click();
  await secondary.getByRole("button", { name: "Open AI Inbox" }).click();

  const inbox = page.getByTestId("assistant-inbox-panel");
  await expect(inbox).toBeVisible();
  await expect(
    inbox.getByRole("button", { name: "Help for AI Inbox" }),
  ).toBeVisible();
  const batch = inbox
    .getByTestId("assistant-proposal")
    .filter({ hasText: `Clearer ${suffix}` });
  await expect(batch).toBeVisible();
  const diff = batch.getByTestId("assistant-field-diff");
  await expect(diff).toContainText(front);
  await expect(diff).toContainText(`Clearer question ${suffix}`);
  await batch.getByRole("button", { name: "Approve" }).click();
  await expect(
    batch.getByText("applied", { exact: true }).first(),
  ).toBeVisible();

  const updated = await request.get(`/v1/notes/${note.note_id}`);
  const state = (await updated.json()) as {
    fields: { front: string };
    cards: Array<{ due: string }>;
  };
  expect(state.fields.front).toBe(`Clearer question ${suffix}`);
  expect(state.cards[0]?.due).toBe(dueBefore);

  await batch.getByRole("button", { name: "Open note" }).click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
    `Clearer question ${suffix}`,
  );
});

test("the assistant creates a deck through the AI Inbox", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Deck preset ${suffix}`,
      new_per_day: 20,
      reviews_per_day: 200,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const preset = (await presetResponse.json()) as { preset_id: string };
  const deckName = `AI area ${suffix}`;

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
              id: "toolu_decks",
              name: "propose_decks",
              input: {
                title: `Structure ${suffix}`,
                decks: [
                  {
                    key: "root",
                    name: deckName,
                    preset_id: preset.preset_id,
                  },
                  {
                    key: "child",
                    name: `Child area ${suffix}`,
                    parent_key: "root",
                  },
                ],
              },
            },
          ]
        : [{ type: "text", text: "I added a deck to the AI Inbox." }];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_decks_${calls}`,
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
      "sk-ant-test-decks",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
    localStorage.setItem("fsrs-cards.assistant.propose.anthropic.v1", "on");
  });
  await page.reload();

  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Create a deck for my next topic.");
  await secondary.getByRole("button", { name: "Send message" }).click();
  await expect(
    secondary.getByText("I added a deck to the AI Inbox."),
  ).toBeVisible();
  const conversation = secondary.getByLabel("Assistant conversation");
  await conversation.getByText("Assistant actions (1)").click();
  await secondary.getByRole("button", { name: "Open AI Inbox" }).click();

  const inbox = page.getByTestId("assistant-inbox-panel");
  const batch = inbox
    .getByTestId("assistant-proposal")
    .filter({ hasText: `Structure ${suffix}` });
  await expect(batch).toBeVisible();
  await expect(batch.getByTestId("assistant-deck-preview").first()).toContainText(
    deckName,
  );
  await expect(
    batch.getByTestId("assistant-deck-preview").nth(1),
  ).toContainText(`Child area ${suffix}`);
  await batch.getByRole("button", { name: "Approve" }).click();
  await expect(
    batch.getByText("applied", { exact: true }).first(),
  ).toBeVisible();

  await page.reload();
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(
    sidebar.getByRole("button", { name: deckName, exact: true }),
  ).toBeVisible();
});

test("a bulk assistant job tags a selection in visible batches", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const bulkTag = `bulk-${suffix}`;
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Bulk preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const preset = (await presetResponse.json()) as { preset_id: string };
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: `Bulk deck ${suffix}`, preset_id: preset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteIds: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    const noteResponse = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deck.deck_id,
        fields: {
          front: `Bulk job question ${suffix} ${index}`,
          back: `Bulk answer ${index}`,
        },
      },
    });
    expect(noteResponse.ok()).toBeTruthy();
    noteIds.push((await noteResponse.json()).note_id as string);
  }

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
    const body = route.request().postDataJSON() as {
      messages?: Array<{ role: string; content: unknown }>;
    };
    const first = body.messages?.[0];
    const prompt = typeof first?.content === "string" ? first.content : "";
    const match = prompt.match(/note_ids: (\[[^\]]*\])/);
    const batchIds = match?.[1]
      ? (JSON.parse(match[1]) as string[])
      : [];
    const toolRound = (body.messages ?? []).some(
      (message) =>
        Array.isArray(message.content) &&
        message.content.some(
          (block) =>
            typeof block === "object" &&
            block !== null &&
            (block as { type?: string }).type === "tool_result",
        ),
    );
    calls += 1;
    const content = toolRound
      ? [{ type: "text", text: "Batch done." }]
      : [
          {
            type: "tool_use",
            id: `toolu_bulk_${calls}`,
            name: "propose_tags",
            input: { mode: "add", tags: [bulkTag], note_ids: batchIds },
          },
        ];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_bulk_${calls}`,
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content,
        stop_reason: toolRound ? "end_turn" : "tool_use",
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
      "sk-ant-test-bulk",
    );
    localStorage.setItem(
      "fsrs-cards.assistant.library-read.anthropic.v1",
      "on",
    );
    localStorage.setItem("fsrs-cards.assistant.propose.anthropic.v1", "on");
    localStorage.removeItem("fsrs-cards.assistant.bulk-job.v1");
  });
  await page.reload();

  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`Bulk job question ${suffix}`);
  await search.press("Enter");
  await expect(
    browse.getByRole("row").filter({ hasText: `Bulk job question ${suffix}` }),
  ).toHaveCount(7);
  await browse.getByRole("button", { name: "Select all" }).click();
  const selection = page.getByTestId("browse-selection");
  await expect(selection).toContainText("7 of 7 cards selected");
  await selection.getByRole("button", { name: "Bulk assistant" }).click();

  const secondary = page.getByTestId("secondary-sidebar");
  const setup = secondary.getByTestId("assistant-bulk-setup");
  await expect(setup).toBeVisible();
  await setup.getByLabel("Instruction").fill(`add tag ${bulkTag}`);
  await setup.getByLabel("Notes per batch").fill("5");
  await expect(setup).toContainText("Estimated provider calls: 2");
  await setup.getByRole("button", { name: "Start bulk job" }).click();

  const job = secondary.getByTestId("assistant-bulk-job");
  await expect(job).toBeVisible();
  await expect(job).toContainText("7 of 7 notes · 2 proposal batches", {
    timeout: 30_000,
  });
  await expect(job).toContainText("Bulk job · Done");

  await job.getByRole("button", { name: "Open AI Inbox" }).click();
  const inbox = page.getByTestId("assistant-inbox-panel");
  await expect(
    inbox.getByTestId("assistant-proposal").filter({ hasText: bulkTag }),
  ).toHaveCount(2);

  // Bulk jobs draft proposals only; no note is tagged until approval.
  const tagged = await request.get(`/v1/notes/${noteIds[0]}`);
  expect((await tagged.json()).tags).not.toContain(bulkTag);
});

test("a browse selection opens the assistant with its context", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the browse context E2E deck.");
  }
  const suffix = Date.now();
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: `Browse context deck ${suffix}`, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const front = `Browse context question ${suffix}`;
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Browse context answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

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

  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(front);
  await search.press("Enter");
  const row = browse.getByRole("row").filter({ hasText: front });
  await expect(row).toBeVisible();
  await row.click();

  const selection = page.getByTestId("browse-selection");
  await expect(selection).toContainText("1 of 1 card selected");
  await selection.getByRole("button", { name: "Ask assistant" }).click();

  const secondary = page.getByTestId("secondary-sidebar");
  await expect(secondary).toBeVisible();
  const pending = secondary.getByTestId("assistant-pending-context");
  await expect(pending).toBeVisible();
  await expect(pending).toContainText("Browse selection:");
  await expect(pending).toContainText("1 selected card");
});

test("Explain attaches nothing while library access is off", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the consent-off E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Consent deck ${suffix}`;
  const front = `Consent question ${suffix}`;
  const presetResponse = await request.post(`/v1/presets`, {
    data: {
      name: `Consent preset ${suffix}`,
      new_per_day: 200,
      reviews_per_day: 1000,
    },
  });
  expect(presetResponse.ok()).toBeTruthy();
  const consentPreset = (await presetResponse.json()) as {
    preset_id: string;
  };
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: consentPreset.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Consent answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("fsrs-cards.assistant.provider.v1", "anthropic");
    localStorage.setItem(
      "fsrs-cards.assistant.api-key.anthropic.v1",
      "sk-ant-test-consent",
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
  await page.getByTestId("overview-panel").getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Card actions" }).click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await actions.getByRole("button", { name: "Assistant", exact: true }).click();
  await actions.getByRole("button", { name: "Explain this card" }).click();

  const secondary = page.getByTestId("secondary-sidebar");
  await expect(secondary).toBeVisible();
  await expect(
    secondary.getByText(/Library access is off for Anthropic/),
  ).toBeVisible();
  await expect(
    secondary.getByTestId("assistant-pending-context"),
  ).toHaveCount(0);
  await expect(
    secondary.getByRole("textbox", { name: "Message the assistant" }),
  ).toHaveValue("");
});

test("an assistant draft lands in the AI Inbox and can be approved", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    deck_id: string;
  }>;
  const deckId = deckList[0]?.deck_id;
  if (!deckId) {
    throw new Error("No deck available for the proposal E2E test.");
  }
  const suffix = Date.now();
  const front = `Proposal question ${suffix}`;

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
              id: "toolu_proposal",
              name: "propose_notes",
              input: {
                title: "Draft questions",
                items: [
                  {
                    deck_id: deckId,
                    note_type: "basic",
                    fields: { front, back: "4" },
                    tags: ["math"],
                    label: front,
                  },
                ],
              },
            },
          ]
        : [
            {
              type: "text",
              text: "I added a draft to your AI Inbox.",
            },
          ];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_proposal_${calls}`,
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
      "sk-ant-test-proposal",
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

  await page.getByRole("button", { name: "Toggle secondary sidebar" }).click();
  const secondary = page.getByTestId("secondary-sidebar");
  await secondary
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Draft a question about 2 + 2.");
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("I added a draft to your AI Inbox."),
  ).toBeVisible();
  await conversation.getByText("Assistant actions (1)").click();
  await conversation.getByRole("button", { name: "Open AI Inbox" }).click();

  const inbox = page.getByTestId("assistant-inbox-panel");
  await expect(inbox).toBeVisible();
  await expect(inbox.getByText(front, { exact: false }).first()).toBeVisible();
  await inbox.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(inbox.getByText("applied", { exact: true }).first()).toBeVisible();

  const cards = await request.get(`/v1/browser/cards`, {
    params: { query: front },
  });
  expect(cards.ok()).toBeTruthy();
  expect((await cards.json())["total"]).toBe(1);
});

test("Browse finds semantically related notes after indexing", async ({
  page,
  request,
}) => {
  const retrievalStatus = await request.get("/v1/retrieval/status");
  const retrieval = (await retrievalStatus.json()) as { available: boolean };
  test.skip(
    !retrieval.available,
    "The local embedding model is not installed; semantic related notes are unavailable.",
  );

  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    deck_id: string;
  }>;
  const deckId = deckList[0]?.deck_id;
  if (!deckId) {
    throw new Error("No deck available for the related-notes E2E test.");
  }
  const suffix = Date.now();
  const sourceFront = `Mitosis source ${suffix}`;
  const siblingFront = `Meiosis sibling ${suffix}`;
  const noteIds: string[] = [];
  for (const [front, back] of [
    [
      sourceFront,
      "Mitosis is cell division that produces identical cells.",
    ],
    [
      siblingFront,
      "Meiosis is cell division that produces gametes.",
    ],
  ]) {
    const response = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back },
        tags: ["biology"],
      },
    });
    expect(response.ok()).toBeTruthy();
    const body = (await response.json()) as { note_id: string };
    noteIds.push(body.note_id);
  }
  const indexed = await request.post("/v1/retrieval/index-notes", {
    data: { note_ids: noteIds },
  });
  expect(indexed.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(sourceFront);
  await search.press("Enter");
  const row = browse.getByRole("row").filter({ hasText: sourceFront });
  await expect(row).toBeVisible();
  await row.click();
  await page
    .getByTestId("browse-selection")
    .getByRole("button", { name: "Related", exact: true })
    .click();

  const panel = page.getByTestId("related-notes-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByText(siblingFront, { exact: false })).toBeVisible({
    timeout: 20_000,
  });
});

test("Settings creates and revokes an external assistant token", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("activity-bar")).toBeVisible();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByRole("textbox").fill("Settings");
  await page.keyboard.press("Enter");

  const settings = page.getByTestId("settings-panel");
  const external = settings.getByTestId("external-assistant-settings");
  await expect(
    external.getByRole("heading", { name: "External assistant" }),
  ).toBeVisible();
  await external
    .getByRole("textbox", { name: "Name", exact: true })
    .fill(`E2E token ${Date.now()}`);
  await external
    .getByRole("combobox", { name: "Access", exact: true })
    .selectOption("read");
  await external.getByRole("button", { name: "Create token" }).click();
  await expect(external.getByText(/^fsrs_at_/).first()).toBeVisible();
  await external.getByRole("button", { name: "Revoke" }).first().click();
  await expect(external.getByText(/revoked/)).toBeVisible();
});

test("a Browse filter becomes an approved tag proposal", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    deck_id: string;
  }>;
  const deckId = deckList[0]?.deck_id;
  if (!deckId) {
    throw new Error("No deck available for the tag proposal E2E test.");
  }
  const suffix = Date.now();
  const sourceTag = `bio-${suffix}`;
  const targetTag = `reviewed-${suffix}`;
  for (const front of [`Tag filter one ${suffix}`, `Tag filter two ${suffix}`]) {
    const response = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `${front} answer` },
        tags: [sourceTag],
      },
    });
    expect(response.ok()).toBeTruthy();
  }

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
              id: "toolu_tags",
              name: "propose_tags",
              input: {
                mode: "add",
                tags: [targetTag],
                query: `tag:${sourceTag}`,
                title: "Tag selection",
              },
            },
          ]
        : [{ type: "text", text: "I drafted a tag change." }];
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `msg_tags_${calls}`,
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
      "sk-ant-test-tags",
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
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${sourceTag}`);
  await search.press("Enter");
  await expect(
    browse.getByRole("row").filter({ hasText: `Tag filter one ${suffix}` }),
  ).toBeVisible();
  await page
    .getByTestId("browse-selection")
    .getByRole("button", { name: "Ask assistant" })
    .click();

  const secondary = page.getByTestId("secondary-sidebar");
  const pending = secondary.getByTestId("assistant-pending-context");
  await expect(pending).toContainText(`Filter: tag:${sourceTag}`);
  await expect(
    secondary.getByRole("textbox", { name: "Message the assistant" }),
  ).toHaveValue(/Browse filter/);
  await secondary.getByRole("button", { name: "Send message" }).click();

  const conversation = secondary.getByLabel("Assistant conversation");
  await expect(
    conversation.getByText("I drafted a tag change."),
  ).toBeVisible();
  await conversation.getByText("Assistant actions (1)").click();
  await conversation.getByRole("button", { name: "Open AI Inbox" }).click();

  const inbox = page.getByTestId("assistant-inbox-panel");
  await expect(inbox.getByText("Tag selection", { exact: true })).toBeVisible();
  await expect(
    inbox.getByText(targetTag, { exact: true }),
  ).toBeVisible();
  await expect(inbox.getByText("2 notes", { exact: true }).first()).toBeVisible();
  await inbox.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(inbox.getByText("applied", { exact: true }).first()).toBeVisible();

  const tagged = await request.get(`/v1/browser/cards`, {
    params: { query: `tag:${targetTag}` },
  });
  expect(tagged.ok()).toBeTruthy();
  expect((await tagged.json())["total"]).toBe(2);
});


import { afterEach, describe, expect, it, vi } from "vitest";

import {
  askAssistant,
  assistantModelLabel,
  AssistantProviderError,
  buildAnthropicTools,
  buildResponsesTools,
  buildTurnContent,
  clampAssistantFontSize,
  createConversation,
  deriveConversationTitle,
  executeReadTool,
  extractResponsesOutputText,
  filterConversations,
  isAssistantMode,
  loadAssistantLibraryRead,
  maskApiKey,
  MAX_TOOL_RESULT_CHARS,
  normalizeConversations,
  normalizeReadToolInput,
  providerDefaultModel,
  resolveAssistantModel,
  saveAssistantLibraryRead,
  sortConversations,
  type AssistantConversation,
  type AssistantLibraryReader,
  type ChatTurn,
  withoutLibraryContext,
} from "../src/shell/assistant";

describe("maskApiKey", () => {
  it("shows only the last four characters", () => {
    expect(maskApiKey("sk-ant-api03-abcdef1234")).toBe("****1234");
  });

  it("masks short or empty keys completely", () => {
    expect(maskApiKey("abc")).toBe("****");
    expect(maskApiKey("")).toBe("");
  });
});

describe("assistant font size", () => {
  it("clamps to 80–140 and snaps to whole 10% steps", () => {
    expect(clampAssistantFontSize(100)).toBe(100);
    expect(clampAssistantFontSize(64)).toBe(80);
    expect(clampAssistantFontSize(999)).toBe(140);
    expect(clampAssistantFontSize(104)).toBe(100);
    expect(clampAssistantFontSize(106)).toBe(110);
    expect(clampAssistantFontSize(Number.NaN)).toBe(100);
  });
});

describe("assistant mode", () => {
  it("accepts only chat and skills", () => {
    expect(isAssistantMode("chat")).toBe(true);
    expect(isAssistantMode("skills")).toBe(true);
    expect(isAssistantMode("work")).toBe(false);
    expect(isAssistantMode(null)).toBe(false);
  });
});

describe("conversation titles", () => {
  it("uses the first user message", () => {
    expect(
      deriveConversationTitle([
        { role: "assistant", content: "Hello" },
        { role: "user", content: "How do I study?" },
      ]),
    ).toBe("How do I study?");
  });

  it("collapses whitespace and truncates long titles", () => {
    const title = deriveConversationTitle([
      { role: "user", content: "  one   two\nthree  " },
    ]);
    expect(title).toBe("one two three");

    const long = "word ".repeat(30).trim();
    const truncated = deriveConversationTitle([{ role: "user", content: long }]);
    expect(truncated.length).toBeLessThanOrEqual(48);
    expect(truncated.endsWith("…")).toBe(true);
  });

  it("falls back to New chat without a user turn", () => {
    expect(deriveConversationTitle([])).toBe("New chat");
    expect(
      deriveConversationTitle([{ role: "assistant", content: "Hi" }]),
    ).toBe("New chat");
  });
});

describe("normalizeConversations", () => {
  it("drops malformed entries and fills defaults", () => {
    const normalized = normalizeConversations([
      null,
      { id: "" },
      {
        id: "a",
        messages: [
          { role: "user", content: "Hello" },
          { role: "system", content: "no" },
          "nope",
        ],
      },
      { id: "a", title: "duplicate", messages: [] },
      42,
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toMatchObject({
      id: "a",
      title: "Hello",
      pinned: false,
      archived: false,
    });
    expect(normalized[0]!.messages).toEqual([
      { role: "user", content: "Hello" },
    ]);
  });

  it("normalizes attachment payloads", () => {
    const [conversation] = normalizeConversations([
      {
        id: "a",
        title: "Files",
        messages: [
          {
            role: "user",
            content: "Read this",
            attachments: [
              { id: "f1", name: "a.txt", content: "body" },
              { id: "f2", name: "", content: "dropped" },
            ],
          },
        ],
      },
    ]);
    expect(conversation!.messages[0]!.attachments).toEqual([
      { id: "f1", name: "a.txt", content: "body" },
    ]);
  });

  it("normalizes read receipts and drops malformed ones", () => {
    const [conversation] = normalizeConversations([
      {
        id: "a",
        messages: [
          {
            role: "assistant",
            content: "Answer",
            receipts: [
              { tool: "search_cards", summary: "Searched cards" },
              { tool: "", summary: "dropped" },
              { tool: "get_note" },
            ],
          },
        ],
      },
    ]);
    expect(conversation!.messages[0]!.receipts).toEqual([
      { tool: "search_cards", summary: "Searched cards" },
    ]);
  });

  it("returns an empty list for non-array payloads", () => {
    expect(normalizeConversations({ id: "a" })).toEqual([]);
    expect(normalizeConversations("nope")).toEqual([]);
    expect(normalizeConversations(null)).toEqual([]);
  });
});

describe("sortConversations", () => {
  it("puts pinned chats first, then the most recently updated", () => {
    const base = createConversation(new Date("2026-01-01T00:00:00Z"));
    const older: AssistantConversation = {
      ...base,
      id: "older",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const newer: AssistantConversation = {
      ...base,
      id: "newer",
      updatedAt: "2026-01-03T00:00:00Z",
    };
    const pinned: AssistantConversation = {
      ...base,
      id: "pinned",
      updatedAt: "2026-01-02T00:00:00Z",
      pinned: true,
    };
    expect(
      sortConversations([older, newer, pinned]).map((item) => item.id),
    ).toEqual(["pinned", "newer", "older"]);
  });
});

describe("filterConversations", () => {
  const conversations: AssistantConversation[] = [
    {
      ...createConversation(),
      id: "a",
      title: "Baccarat rules",
      messages: [{ role: "assistant", content: "Banker draws on 7" }],
    },
    {
      ...createConversation(),
      id: "b",
      title: "Study plan",
      messages: [{ role: "user", content: "FSRS scheduling" }],
    },
  ];

  it("matches titles and message text case-insensitively", () => {
    expect(filterConversations(conversations, "BAC").map((c) => c.id)).toEqual([
      "a",
    ]);
    expect(
      filterConversations(conversations, "scheduling").map((c) => c.id),
    ).toEqual(["b"]);
  });

  it("returns everything for an empty query", () => {
    expect(filterConversations(conversations, "  ")).toHaveLength(2);
  });
});

describe("assistant model selection", () => {
  it("uses the provider default when nothing valid was chosen", () => {
    expect(providerDefaultModel("deepseek")).toBe("deepseek-flash");
    expect(resolveAssistantModel("deepseek", undefined)).toBe("deepseek-flash");
    expect(resolveAssistantModel("deepseek", "claude-opus-5-5")).toBe(
      "deepseek-flash",
    );
  });

  it("keeps a model that belongs to the provider", () => {
    expect(resolveAssistantModel("deepseek", "deepseek-flash")).toBe(
      "deepseek-flash",
    );
    expect(resolveAssistantModel("deepseek", "deepseek-v4-pro")).toBe(
      "deepseek-flash",
    );
    expect(resolveAssistantModel("anthropic", "claude-sonnet-5-5")).toBe(
      "claude-sonnet-5-5",
    );
  });

  it("labels known models and falls back to the id", () => {
    expect(assistantModelLabel("deepseek", "deepseek-flash")).toBe(
      "V4.1 Flash",
    );
    expect(assistantModelLabel("deepseek", "custom-model")).toBe("custom-model");
  });

  it("preserves a conversation's model through normalization", () => {
    const [kept, dropped] = normalizeConversations([
      { id: "a", model: "deepseek-v4-pro", messages: [] },
      { id: "b", model: "  ", messages: [] },
    ]);
    expect(kept!.model).toBe("deepseek-v4-pro");
    expect(dropped!.model).toBeUndefined();
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createLibrary(overrides: Partial<AssistantLibraryReader> = {}) {
  return {
    searchCards: vi.fn().mockResolvedValue({ rows: [] }),
    getNote: vi.fn().mockResolvedValue({ id: "note-1" }),
    listDecks: vi.fn().mockResolvedValue([]),
    listNoteTypes: vi.fn().mockResolvedValue([]),
    listTags: vi.fn().mockResolvedValue([]),
    ...overrides,
  } satisfies AssistantLibraryReader;
}

describe("assistant read tools", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds provider-specific tool schemas", () => {
    const names = [
      "search_cards",
      "get_note",
      "get_current_card",
      "get_editing_note",
      "list_decks",
      "list_note_types",
      "get_note_type",
      "find_related",
      "get_selection",
      "list_tags",
      "list_presets",
    ];
    const anthropic = buildAnthropicTools() as Array<{
      name: string;
      type?: string;
      input_schema?: unknown;
    }>;
    expect(anthropic[0]).toEqual({
      type: "web_search_20250305",
      name: "web_search",
      max_uses: 5,
    });
    expect(anthropic.slice(1).map((tool) => tool.name)).toEqual(names);
    expect(anthropic[1]!.input_schema).toBeDefined();
    expect(buildAnthropicTools(false)).toHaveLength(1);

    const proposalNames = [
      ...names,
      "propose_notes",
      "propose_tags",
      "propose_updates",
      "propose_decks",
      "propose_moves",
      "get_inbox_summary",
    ];
    expect(
      (buildAnthropicTools(true, true) as Array<{ name: string }>)
        .slice(1)
        .map((tool) => tool.name),
    ).toEqual(proposalNames);
    expect(
      (buildAnthropicTools(false, true) as Array<{ name: string }>).map(
        (tool) => tool.name,
      ),
    ).toEqual(["web_search"]);

    const withLibrary = buildResponsesTools(true) as Array<{
      type: string;
      name?: string;
      parameters?: unknown;
    }>;
    expect(withLibrary[0]).toEqual({ type: "web_search" });
    expect(withLibrary.slice(1).map((tool) => tool.name)).toEqual(names);
    expect(withLibrary[1]!.parameters).toBeDefined();
    expect(
      (buildResponsesTools(true, true) as Array<{ name?: string }>)
        .slice(1)
        .map((tool) => tool.name),
    ).toEqual(proposalNames);
    expect(buildResponsesTools(false)).toEqual([{ type: "web_search" }]);
    expect(buildResponsesTools(false, false, "deepseek")).toEqual([
      { type: "deepseek_web_search" },
      { type: "deepseek_read_url" },
    ]);
    expect(
      (buildResponsesTools(true, false, "deepseek") as Array<{
        name?: string;
      }>)
        .slice(2)
        .map((tool) => tool.name),
    ).toEqual(names);
  });

  it("validates and clamps tool arguments", () => {
    expect(
      normalizeReadToolInput("search_cards", { query: "  mitosis ", limit: 999 }),
    ).toEqual({ query: "mitosis", limit: 50 });
    expect(normalizeReadToolInput("search_cards", {})).toEqual({
      error: "search_cards needs a non-empty query.",
    });
    expect(normalizeReadToolInput("get_note", { note_id: " n1 " })).toEqual({
      noteId: "n1",
    });
    expect(normalizeReadToolInput("get_note", {})).toEqual({
      error: "get_note needs a note_id.",
    });
    expect(
      normalizeReadToolInput("get_note_type", { note_type: " basic " }),
    ).toEqual({ noteType: "basic" });
    expect(normalizeReadToolInput("get_note_type", {})).toEqual({
      error: "get_note_type needs a note_type.",
    });
    expect(normalizeReadToolInput("list_decks", { ignored: true })).toEqual({});
    expect(
      normalizeReadToolInput("find_related", {
        query: "cell division",
        filter: "tag:biology",
        limit: 999,
      }),
    ).toEqual({
      query: "cell division",
      limit: 30,
      filter: "tag:biology",
    });
    expect(
      normalizeReadToolInput("find_related", { note_id: "n1" }),
    ).toEqual({ noteId: "n1", limit: 10, filter: "" });
    expect(
      normalizeReadToolInput("find_related", {
        query: "x",
        note_id: "n1",
      }),
    ).toEqual({
      error: "find_related needs exactly one of query or note_id.",
    });
    expect(
      normalizeReadToolInput("get_selection", { offset: 10, limit: 999 }),
    ).toEqual({ selectionOffset: 10, selectionLimit: 50 });
    expect(normalizeReadToolInput("get_selection", {})).toEqual({
      selectionOffset: 0,
      selectionLimit: 20,
    });
  });

  it("validates a propose_tags payload", () => {
    expect(
      normalizeReadToolInput("propose_tags", {
        mode: "add",
        tags: [" reviewed ", "reviewed", ""],
        note_ids: ["n1"],
        title: "Tag them",
      }),
    ).toEqual({
      tagProposal: {
        mode: "add",
        tags: ["reviewed"],
        note_ids: ["n1"],
        title: "Tag them",
      },
    });
    expect(
      normalizeReadToolInput("propose_tags", { mode: "bad", tags: ["x"] }),
    ).toEqual({
      error: "propose_tags mode must be add, remove, or replace.",
    });
    expect(
      normalizeReadToolInput("propose_tags", { mode: "add", tags: [] }),
    ).toEqual({ error: "propose_tags needs at least one tag." });
  });

  it("validates a propose_notes payload", () => {
    expect(
      normalizeReadToolInput("propose_notes", {
        title: "Drafts",
        items: [
          {
            deck_id: "deck-1",
            note_type: "basic",
            fields: { front: "Q", back: "A" },
            tags: ["ai"],
            importance_tier: "A",
          },
        ],
      }),
    ).toEqual({
      proposal: {
        title: "Drafts",
        items: [
          {
            deck_id: "deck-1",
            note_type: "basic",
            fields: { front: "Q", back: "A" },
            tags: ["ai"],
            importance_tier: "a",
          },
        ],
      },
    });
    // A legacy numeric tier maps onto a/b/c; an omitted tier defaults to c.
    expect(
      normalizeReadToolInput("propose_notes", {
        items: [
          {
            deck_id: "deck-1",
            note_type: "basic",
            fields: { front: "Q" },
            priority: 2,
          },
        ],
      }),
    ).toMatchObject({
      proposal: { items: [{ importance_tier: "b" }] },
    });
    expect(
      normalizeReadToolInput("propose_notes", {
        items: [
          {
            deck_id: "deck-1",
            note_type: "basic",
            fields: { front: "Q" },
          },
        ],
      }),
    ).toMatchObject({
      proposal: { items: [{ importance_tier: "c" }] },
    });
    expect(
      normalizeReadToolInput("propose_notes", {
        items: [{ deck_id: "", note_type: "basic", fields: {} }],
      }),
    ).toEqual({ error: "item 1 needs deck_id and note_type." });
    expect(
      normalizeReadToolInput("propose_notes", {
        items: [
          { deck_id: "deck-1", note_type: "basic", fields: { front: 1 } },
        ],
      }),
    ).toEqual({ error: "item 1 field front must be text." });
    expect(normalizeReadToolInput("propose_notes", { items: [] })).toEqual({
      error: "propose_notes needs 1 to 20 items.",
    });
  });

  it("validates a propose_updates payload", () => {
    expect(
      normalizeReadToolInput("propose_updates", {
        title: "Clearer",
        items: [
          {
            note_id: " n1 ",
            fields: { front: "Clearer question" },
            reason: "ambiguous wording",
          },
        ],
      }),
    ).toEqual({
      updateProposal: {
        title: "Clearer",
        items: [
          {
            note_id: "n1",
            fields: { front: "Clearer question" },
            reason: "ambiguous wording",
          },
        ],
      },
    });
    expect(
      normalizeReadToolInput("propose_updates", {
        items: [{ note_id: "", fields: { front: "Q" } }],
      }),
    ).toEqual({ error: "item 1 needs a note_id." });
    expect(
      normalizeReadToolInput("propose_updates", {
        items: [{ note_id: "n1", fields: { front: 1 } }],
      }),
    ).toEqual({ error: "item 1 field front must be text." });
    expect(
      normalizeReadToolInput("propose_updates", {
        items: [{ note_id: "n1", fields: {} }],
      }),
    ).toEqual({ error: "item 1 needs at least one changed field." });
    expect(
      normalizeReadToolInput("propose_updates", { items: [] }),
    ).toEqual({ error: "propose_updates needs 1 to 20 items." });
  });

  it("creates a rewrite proposal only while propose consent is on", async () => {
    const createUpdateProposal = vi.fn().mockResolvedValue({
      batch_id: "batch-rewrite",
      status: "pending",
      counts: { pending: 1 },
      items: [
        {
          ordinal: 0,
          status: "pending",
          label: "Question",
          validation: { ok: true },
          result: null,
        },
      ],
    } as never);
    const library = createLibrary({ createUpdateProposal });
    const input = {
      items: [{ note_id: "n1", fields: { front: "Clearer question" } }],
    };

    const blocked = await executeReadTool(library, "propose_updates", input);
    expect(blocked.isError).toBe(true);
    expect(createUpdateProposal).not.toHaveBeenCalled();

    const outcome = await executeReadTool(
      library,
      "propose_updates",
      input,
      true,
    );
    expect(outcome.isError).toBe(false);
    expect(createUpdateProposal).toHaveBeenCalledWith({
      items: [{ note_id: "n1", fields: { front: "Clearer question" } }],
    });
    expect(outcome.receipt.batchId).toBe("batch-rewrite");
    expect(outcome.receipt.summary).toContain("rewrite");
  });

  it("validates a propose_decks payload", () => {
    expect(
      normalizeReadToolInput("propose_decks", {
        title: "Structure",
        decks: [
          { key: "root", name: " Area ", preset_id: "p1" },
          { key: "child", name: "Child", parent_key: "root" },
        ],
      }),
    ).toEqual({
      deckProposal: {
        title: "Structure",
        decks: [
          { key: "root", name: "Area", preset_id: "p1" },
          { key: "child", name: "Child", parent_key: "root" },
        ],
      },
    });
    expect(
      normalizeReadToolInput("propose_decks", {
        decks: [
          { key: "a", name: "A", parent_key: "b", parent_id: "d1" },
        ],
      }),
    ).toEqual({
      error: "deck 1 may name parent_key or parent_id, not both.",
    });
    expect(
      normalizeReadToolInput("propose_decks", {
        decks: [{ key: "a", name: "A" }, { key: "a", name: "B" }],
      }),
    ).toEqual({ error: "deck key a is used twice." });
    expect(
      normalizeReadToolInput("propose_decks", {
        decks: [{ key: "a", name: "A", parent_key: "missing" }],
      }),
    ).toEqual({ error: "deck a names an unknown parent_key." });
    expect(
      normalizeReadToolInput("propose_decks", { decks: [] }),
    ).toEqual({ error: "propose_decks needs 1 to 20 decks." });
  });

  it("validates a propose_moves payload", () => {
    expect(
      normalizeReadToolInput("propose_moves", {
        deck_id: " d1 ",
        note_ids: ["n1", "n1", "n2"],
        title: "Move them",
      }),
    ).toEqual({
      moveProposal: {
        deck_id: "d1",
        note_ids: ["n1", "n1", "n2"],
        title: "Move them",
      },
    });
    expect(
      normalizeReadToolInput("propose_moves", { deck_id: "" }),
    ).toEqual({ error: "propose_moves needs a deck_id." });
    expect(
      normalizeReadToolInput("propose_moves", {
        deck_id: "d1",
        query: "tag:biology",
      }),
    ).toEqual({
      moveProposal: { deck_id: "d1", query: "tag:biology" },
    });
  });

  it("creates organization proposals only while propose consent is on", async () => {
    const createDeckProposal = vi.fn().mockResolvedValue({
      batch_id: "batch-decks",
      status: "pending",
      counts: { pending: 1 },
      items: [
        {
          ordinal: 0,
          status: "pending",
          label: "Area",
          validation: { ok: true },
          result: null,
        },
      ],
    } as never);
    const createMoveProposal = vi.fn().mockResolvedValue({
      batch_id: "batch-moves",
      status: "pending",
      counts: { pending: 1 },
      items: [
        {
          ordinal: 0,
          status: "pending",
          label: "Target",
          validation: { ok: true, note_count: 2 },
          result: null,
        },
      ],
    } as never);
    const listPresets = vi.fn().mockResolvedValue([
      { preset_id: "p1", name: "Standard", desired_retention: 0.9 },
    ]);
    const library = createLibrary({
      createDeckProposal,
      createMoveProposal,
      listPresets,
    });

    const presets = await executeReadTool(library, "list_presets", {});
    expect(presets.isError).toBe(false);
    expect(presets.content).toContain("Standard");
    expect(presets.content).not.toContain("desired_retention");

    const blocked = await executeReadTool(
      library,
      "propose_decks",
      { decks: [{ key: "a", name: "Area", preset_id: "p1" }] },
    );
    expect(blocked.isError).toBe(true);
    expect(createDeckProposal).not.toHaveBeenCalled();

    const decks = await executeReadTool(
      library,
      "propose_decks",
      { decks: [{ key: "a", name: "Area", preset_id: "p1" }] },
      true,
    );
    expect(decks.isError).toBe(false);
    expect(decks.receipt.batchId).toBe("batch-decks");

    const moves = await executeReadTool(
      library,
      "propose_moves",
      { deck_id: "d1", note_ids: ["n1", "n2"] },
      true,
    );
    expect(moves.isError).toBe(false);
    expect(createMoveProposal).toHaveBeenCalledWith({
      deck_id: "d1",
      note_ids: ["n1", "n2"],
    });
    expect(moves.receipt.summary).toContain("2 notes");
  });

  it("runs a read tool and truncates oversized results", async () => {
    const searchCards = vi
      .fn()
      .mockResolvedValue("x".repeat(MAX_TOOL_RESULT_CHARS * 2));
    const library = createLibrary({ searchCards });

    const outcome = await executeReadTool(library, "search_cards", {
      query: "mitosis",
      limit: 500,
    });

    expect(outcome.isError).toBe(false);
    expect(searchCards).toHaveBeenCalledWith("mitosis", 50);
    expect(outcome.receipt.summary).toContain("mitosis");
    expect(outcome.content).toContain('"truncated":true');
    expect(outcome.content.length).toBeLessThan(MAX_TOOL_RESULT_CHARS + 300);
  });

  it("truncates long note field values", async () => {
    const getNote = vi.fn().mockResolvedValue({
      id: "n1",
      fields: { front: "x".repeat(5_000) },
    });
    const outcome = await executeReadTool(createLibrary({ getNote }), "get_note", {
      note_id: "n1",
    });

    const parsed = JSON.parse(outcome.content) as {
      fields: { front: string };
    };
    expect(parsed.fields.front).toContain("truncated");
    expect(parsed.fields.front.length).toBeLessThan(4_100);
  });

  it("reads the card on screen, including its answer", async () => {
    const getCurrentCard = vi.fn().mockResolvedValue({
      noteId: "n1",
      cardId: "c1",
      deckId: "d1",
      kind: "basic",
      label: "Basic · Forward",
      question: "What is mitosis?",
      answer: "Cell division",
      options: [],
      answerRevealed: false,
      noteSnapshot: "front: What is mitosis?\nback: Cell division",
    });
    const library = createLibrary({ getCurrentCard });

    expect(normalizeReadToolInput("get_current_card", { ignored: true })).toEqual(
      {},
    );

    const outcome = await executeReadTool(library, "get_current_card", {});

    expect(outcome.isError).toBe(false);
    expect(outcome.receipt.summary).toBe("Read the current card (Basic · Forward)");
    expect(JSON.parse(outcome.content)).toMatchObject({
      card_id: "c1",
      note_id: "n1",
      kind: "basic",
      question: "What is mitosis?",
      answer: "Cell division",
      answer_revealed: false,
      note_snapshot: "front: What is mitosis?\nback: Cell division",
    });
  });

  it("bounds a very large on-screen card result", async () => {
    const getCurrentCard = vi.fn().mockResolvedValue({
      noteId: "n1",
      cardId: "c1",
      deckId: null,
      kind: "multiple_choice",
      label: "Multiple Choice · Card 1",
      question: "q".repeat(5_000),
      answer: "a".repeat(5_000),
      options: Array.from({ length: 20 }, () => "o".repeat(800)),
      answerRevealed: true,
    });

    const outcome = await executeReadTool(
      createLibrary({ getCurrentCard }),
      "get_current_card",
      {},
    );

    const parsed = JSON.parse(outcome.content) as {
      question: string;
      answer: string;
      options: string[];
    };
    expect(parsed.question).toContain("truncated");
    expect(parsed.answer).toContain("truncated");
    expect(parsed.options).toHaveLength(12);
    expect(parsed.options[0]).toContain("truncated");
  });

  it("bounds the on-screen card's note snapshot", async () => {
    const getCurrentCard = vi.fn().mockResolvedValue({
      noteId: "n1",
      cardId: "c1",
      deckId: null,
      kind: "basic",
      label: "Basic",
      question: "q",
      answer: "a",
      options: [],
      answerRevealed: true,
      noteSnapshot: "n".repeat(9_000),
    });

    const outcome = await executeReadTool(
      createLibrary({ getCurrentCard }),
      "get_current_card",
      {},
    );

    const parsed = JSON.parse(outcome.content) as { note_snapshot: string };
    expect(parsed.note_snapshot).toContain("truncated");
    expect(parsed.note_snapshot.length).toBeLessThan(4_100);
  });

  it("reports when no review card is open", async () => {
    const noCard = vi.fn().mockResolvedValue(null);
    const empty = await executeReadTool(
      createLibrary({ getCurrentCard: noCard }),
      "get_current_card",
      {},
    );
    expect(empty.isError).toBe(true);
    expect(empty.receipt.summary).toBe("No card is open in Review");
    expect(empty.content).toContain("No card is open in Review");

    const missing = await executeReadTool(
      createLibrary(),
      "get_current_card",
      {},
    );
    expect(missing.isError).toBe(true);
  });

  it("reads the note open in the Notes editor", async () => {
    const getEditingNote = vi.fn().mockResolvedValue({
      noteId: "n1",
      noteTypeKey: "basic_user_ai_note",
      noteTypeName: "Basic with user and AI note field",
      fieldNames: ["front", "back", "source", "User Note", "AI Note"],
      label: "Basic with user and AI note field",
      dirty: false,
      note: {
        note_id: "n1",
        note_type: "basic_user_ai_note",
        fields: { front: "Question", back: "Answer", "AI Note": "" },
        tags: [],
      },
    });

    expect(normalizeReadToolInput("get_editing_note", { ignored: true })).toEqual(
      {},
    );

    const outcome = await executeReadTool(
      createLibrary({ getEditingNote }),
      "get_editing_note",
      {},
    );

    expect(outcome.isError).toBe(false);
    expect(outcome.receipt.summary).toContain("Read the note in the editor");
    expect(JSON.parse(outcome.content)).toMatchObject({
      note_id: "n1",
      note_type_key: "basic_user_ai_note",
      field_names: ["front", "back", "source", "User Note", "AI Note"],
      dirty: false,
    });
  });

  it("warns when the open note has unsaved changes", async () => {
    const getEditingNote = vi.fn().mockResolvedValue({
      noteId: "n1",
      noteTypeKey: "basic_user_ai_note",
      noteTypeName: "Basic with user and AI note field",
      fieldNames: ["front", "back", "AI Note"],
      label: "Basic with user and AI note field",
      dirty: true,
      note: { fields: { front: "Question", "AI Note": "" } },
    });

    const outcome = await executeReadTool(
      createLibrary({ getEditingNote }),
      "get_editing_note",
      {},
    );

    expect(outcome.isError).toBe(false);
    const parsed = JSON.parse(outcome.content) as {
      dirty: boolean;
      warning: string;
    };
    expect(parsed.dirty).toBe(true);
    expect(parsed.warning).toContain("save");
  });

  it("reports when no note is open in the Notes editor", async () => {
    const noNote = vi.fn().mockResolvedValue(null);
    const empty = await executeReadTool(
      createLibrary({ getEditingNote: noNote }),
      "get_editing_note",
      {},
    );
    expect(empty.isError).toBe(true);
    expect(empty.receipt.summary).toBe("No note is open in Notes");

    const missing = await executeReadTool(
      createLibrary(),
      "get_editing_note",
      {},
    );
    expect(missing.isError).toBe(true);
  });

  it("reads a note type's authoring schema without CSS", async () => {
    const listNoteTypes = vi.fn().mockResolvedValue([
      {
        note_type_id: "nt1",
        key: "basic",
        name: "Basic",
        kind: "basic",
        allows_multiple_correct: false,
        fields: [
          {
            name: "front",
            field_type: "text",
            required: true,
            ordinal: 0,
            exclude_from_search: false,
          },
        ],
        templates: [
          {
            key: "card-1",
            name: "Card 1",
            ordinal: 0,
            render: {
              kind: "basic",
              question: "{{front}}",
              answer: "{{back}}",
              css: ".card { color: red; }",
            },
          },
        ],
      },
    ]);
    const outcome = await executeReadTool(
      createLibrary({ listNoteTypes }),
      "get_note_type",
      { note_type: "basic" },
    );
    expect(outcome.isError).toBe(false);
    const parsed = JSON.parse(outcome.content) as {
      fields: Array<{ name: string }>;
      templates: Array<{ question: string }>;
    };
    expect(parsed.fields[0]?.name).toBe("front");
    expect(parsed.templates[0]?.question).toBe("{{front}}");
    expect(outcome.content).not.toContain("color: red");
  });

  it("creates a proposal only while propose consent is on", async () => {
    const createProposal = vi.fn().mockResolvedValue({
      batch_id: "batch-1",
      status: "pending",
      counts: { pending: 1 },
      items: [
        {
          ordinal: 0,
          status: "pending",
          label: "Q",
          validation: { ok: true },
          result: null,
        },
      ],
    } as never);
    const library = createLibrary({ createProposal });
    const input = {
      items: [
        {
          deck_id: "deck-1",
          note_type: "basic",
          fields: { front: "Q", back: "A" },
        },
      ],
    };

    const blocked = await executeReadTool(library, "propose_notes", input);
    expect(blocked.isError).toBe(true);
    expect(createProposal).not.toHaveBeenCalled();

    const outcome = await executeReadTool(
      library,
      "propose_notes",
      input,
      true,
    );
    expect(outcome.isError).toBe(false);
    expect(outcome.receipt.batchId).toBe("batch-1");
    expect(outcome.receipt.itemCount).toBe(1);
    expect(outcome.receipt.status).toBe("pending");
  });

  it("runs find_related and bounds the hits", async () => {
    const findRelated = vi.fn().mockResolvedValue({
      indexed: 2,
      total: 2,
      coverage: 1,
      items: [
        {
          note_id: "n1",
          deck_id: "d1",
          note_type: "basic",
          fields: { front: "Mitosis", back: "Cell division" },
          tags: ["biology"],
          score: 0.91,
        },
      ],
    });
    const outcome = await executeReadTool(
      createLibrary({ findRelated }),
      "find_related",
      { query: "mitosis" },
    );
    expect(outcome.isError).toBe(false);
    expect(outcome.receipt.summary).toContain("1 related note");
    expect(findRelated).toHaveBeenCalledWith({ query: "mitosis", limit: 10 });
    expect(outcome.content).toContain("Mitosis");
  });

  it("pages a selection and creates a tag proposal", async () => {
    const getSelection = vi.fn().mockResolvedValue({
      total: 2,
      offset: 0,
      limit: 1,
      has_more: true,
      items: [
        {
          note_id: "n1",
          note_type: "basic",
          deck_id: "d1",
          preview: "Question",
          tags: ["biology"],
        },
      ],
    });
    const createTagProposal = vi.fn().mockResolvedValue({
      batch_id: "batch-tags",
      status: "pending",
      counts: { pending: 1 },
      items: [
        {
          ordinal: 0,
          status: "pending",
          label: "2 notes",
          validation: { ok: true, note_count: 2 },
          result: null,
        },
      ],
    } as never);
    const library = createLibrary({ getSelection, createTagProposal });

    const page = await executeReadTool(library, "get_selection", {
      offset: 0,
      limit: 1,
    });
    expect(page.isError).toBe(false);
    expect(page.receipt.summary).toContain("2 notes");

    const proposal = await executeReadTool(
      library,
      "propose_tags",
      { mode: "add", tags: ["reviewed"] },
      true,
    );
    expect(proposal.isError).toBe(false);
    expect(proposal.receipt.batchId).toBe("batch-tags");
    expect(createTagProposal).toHaveBeenCalledWith({
      mode: "add",
      tags: ["reviewed"],
    });
  });

  it("strips scheduling state and card options from reads", async () => {
    const searchCards = vi.fn().mockResolvedValue({
      total: 1,
      limit: 20,
      offset: 0,
      items: [
        {
          card_id: "c1",
          note_id: "n1",
          deck_path: "Biology",
          fields: { front: "Question" },
          due: "2026-01-01T00:00:00Z",
          state: 2,
          importance_tier: "b",
          flag: 1,
          stability: 3.5,
          suspended: false,
        },
      ],
    });
    const getNote = vi.fn().mockResolvedValue({
      note_id: "n1",
      fields: { front: "Question" },
      cards: [
        {
          card_id: "c1",
          due: "2026-01-01T00:00:00Z",
          state: 2,
          importance_tier: "b",
          template: "Card 1",
        },
      ],
    });
    const library = createLibrary({ searchCards, getNote });

    const search = JSON.parse(
      (await executeReadTool(library, "search_cards", { query: "x" })).content,
    ) as {
      items: Array<Record<string, unknown> & { fields: { front: string } }>;
    };
    expect(search.items[0]!.due).toBeUndefined();
    expect(search.items[0]!.importance_tier).toBeUndefined();
    expect(search.items[0]!.state).toBeUndefined();
    expect(search.items[0]!.fields.front).toBe("Question");

    const note = JSON.parse(
      (await executeReadTool(library, "get_note", { note_id: "n1" })).content,
    ) as { cards: Array<Record<string, unknown>> };
    expect(note.cards[0]!.due).toBeUndefined();
    expect(note.cards[0]!.importance_tier).toBeUndefined();
    expect(note.cards[0]!.template).toBe("Card 1");
  });

  it("bounds deck and note-type metadata", async () => {
    const listDecks = vi.fn().mockResolvedValue([
      {
        deck_id: "d1",
        name: "Biology",
        parent_id: null,
        position: 1,
        preset_id: "p1",
      },
    ]);
    const listNoteTypes = vi.fn().mockResolvedValue([
      {
        note_type_id: "t1",
        key: "basic",
        name: "Basic",
        kind: "basic",
        note_count: 2,
        fields: [{ name: "front" }, { name: "back" }],
        templates: [{ answer: "secret" }],
      },
    ]);
    const library = createLibrary({ listDecks, listNoteTypes });

    const decks = await executeReadTool(library, "list_decks", {});
    expect(JSON.parse(decks.content)).toEqual([
      { deck_id: "d1", name: "Biology", parent_id: null, position: 1 },
    ]);

    const types = await executeReadTool(library, "list_note_types", {});
    const parsed = JSON.parse(types.content) as Array<{
      fields: unknown[];
      templates?: unknown;
    }>;
    expect(parsed[0]!.fields).toEqual(["front", "back"]);
    expect(parsed[0]!.templates).toBeUndefined();
  });

  it("returns tool failures as data, not exceptions", async () => {
    const library = createLibrary({
      getNote: vi.fn().mockRejectedValue(new Error("boom")),
    });

    const outcome = await executeReadTool(library, "get_note", {
      note_id: "n1",
    });
    expect(outcome.isError).toBe(true);
    expect(outcome.content).toContain("boom");

    const unknown = await executeReadTool(library, "delete_everything", {});
    expect(unknown.isError).toBe(true);
  });

  it("stores library consent per provider", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });

    expect(loadAssistantLibraryRead("deepseek")).toBe(false);
    saveAssistantLibraryRead("deepseek", true);
    expect(loadAssistantLibraryRead("deepseek")).toBe(true);
    expect(loadAssistantLibraryRead("openai")).toBe(false);
    saveAssistantLibraryRead("deepseek", false);
    expect(loadAssistantLibraryRead("deepseek")).toBe(false);
  });

  it("advertises only web search when the library scope is off", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "Hi." }],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await askAssistant("openai", "sk-test", [
      { role: "user", content: "Hello" },
    ]);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as { tools?: unknown };
    expect(body.tools).toEqual([{ type: "web_search" }]);
  });

  it("runs the DeepSeek function-call loop and records receipts", async () => {
    const searchCards = vi.fn().mockResolvedValue({ rows: [{ id: "c1" }] });
    const library = createLibrary({ searchCards });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          status: "completed",
          output: [
            {
              type: "function_call",
              call_id: "call_1",
              name: "search_cards",
              arguments: JSON.stringify({ query: "mitosis", limit: 5 }),
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          status: "completed",
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Found one card." }],
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const reply = await askAssistant(
      "deepseek",
      "sk-test",
      [{ role: "user", content: "Find mitosis cards" }],
      undefined,
      library,
    );

    expect(reply.text).toBe("Found one card.");
    expect(reply.receipts).toHaveLength(1);
    expect(reply.receipts[0]!.summary).toContain("mitosis");
    expect(searchCards).toHaveBeenCalledWith("mitosis", 5);

    const firstBody = JSON.parse(
      String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body),
    ) as { tools: Array<{ type: string }> };
    expect(firstBody.tools.slice(0, 2)).toEqual([
      { type: "deepseek_web_search" },
      { type: "deepseek_read_url" },
    ]);
    expect(
      firstBody.tools.some(
        (tool) =>
          tool.type === "function" &&
          (tool as { name?: string }).name === "search_cards",
      ),
    ).toBe(true);

    const secondBody = JSON.parse(
      String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body),
    ) as { input: unknown[] };
    expect(secondBody.input).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "function_call_output",
          call_id: "call_1",
        }),
      ]),
    );
  });

  it("runs the OpenAI Responses tool loop with web search", async () => {
    const getNote = vi.fn().mockResolvedValue({ id: "n1", front: "Hi" });
    const library = createLibrary({ getNote });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          status: "completed",
          output: [
            { type: "web_search_call", status: "completed" },
            {
              type: "function_call",
              call_id: "call_1",
              name: "get_note",
              arguments: JSON.stringify({ note_id: "n1" }),
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          status: "completed",
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "It says Hi." }],
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const reply = await askAssistant(
      "openai",
      "sk-test",
      [{ role: "user", content: "Read note n1" }],
      "gpt-4o-mini",
      library,
    );

    expect(reply.text).toBe("It says Hi.");
    expect(reply.receipts).toHaveLength(1);
    expect(getNote).toHaveBeenCalledWith("n1");

    const [url, firstInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/responses");
    const firstBody = JSON.parse(String(firstInit.body)) as {
      model: string;
      tools: Array<{ type: string; name?: string }>;
      reasoning?: unknown;
    };
    expect(firstBody.model).toBe("gpt-4o-mini");
    expect(firstBody.tools[0]).toEqual({ type: "web_search" });
    expect(
      firstBody.tools.some(
        (tool) => tool.type === "function" && tool.name === "get_note",
      ),
    ).toBe(true);
    expect(firstBody.reasoning).toBeUndefined();

    const secondBody = JSON.parse(
      String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body),
    ) as { input: unknown[] };
    expect(secondBody.input).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "function_call_output",
          call_id: "call_1",
        }),
      ]),
    );
  });
});

describe("Anthropic web search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("declares the server-side web_search tool on every request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [
          {
            type: "server_tool_use",
            id: "srvtoolu_1",
            name: "web_search",
            input: { query: "FSRS paper" },
          },
          {
            type: "web_search_tool_result",
            tool_use_id: "srvtoolu_1",
            content: [],
          },
          { type: "text", text: "Here is a link.", citations: [] },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const reply = await askAssistant("anthropic", "sk-ant-test", [
      { role: "user", content: "Find the FSRS paper" },
    ]);

    expect(reply.text).toBe("Here is a link.");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(init.body)) as {
      model: string;
      tools: Array<{ type: string; name?: string; max_uses?: number }>;
    };
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.tools[0]).toEqual({
      type: "web_search_20250305",
      name: "web_search",
      max_uses: 5,
    });
  });
});

describe("DeepSeek Responses API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extracts message text and skips reasoning and search items", () => {
    expect(
      extractResponsesOutputText({
        output: [
          { type: "reasoning", content: [{ type: "reasoning_text", text: "hmm" }] },
          { type: "web_search_call", status: "completed" },
          {
            type: "message",
            content: [
              { type: "output_text", text: "First" },
              { type: "output_text", text: "Second" },
            ],
          },
        ],
      }),
    ).toBe("First\nSecond");
    expect(extractResponsesOutputText({ output: [] })).toBe("");
    expect(extractResponsesOutputText(null)).toBe("");
  });

  it("calls the Responses API with the DeepSeek web tools", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "completed",
          output: [
            { type: "web_search_call", status: "completed" },
            {
              type: "message",
              content: [{ type: "output_text", text: "Answer with a link." }],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const reply = await askAssistant("deepseek", "sk-test", [
      { role: "user", content: "Find the FSRS paper." },
    ]);

    expect(reply.text).toBe("Answer with a link.");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.deepseek.com/responses");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test",
    );
    const body = JSON.parse(String(init.body)) as {
      model: string;
      instructions?: string;
      tools: unknown;
      input: unknown;
      reasoning: unknown;
    };
    expect(body.model).toBe("deepseek-flash");
    expect(body.instructions).toContain("search the web");
    expect(body.tools).toEqual([
      { type: "deepseek_web_search" },
      { type: "deepseek_read_url" },
    ]);
    expect(body.input).toEqual([
      { role: "user", content: "Find the FSRS paper." },
    ]);
    expect(body.reasoning).toEqual({ effort: "none" });
  });

  it("falls back to Flash when a removed model is requested", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Done." }],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await askAssistant(
      "deepseek",
      "sk-test",
      [{ role: "user", content: "Hi" }],
      "deepseek-v4-pro",
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((JSON.parse(String(init.body)) as { model: string }).model).toBe(
      "deepseek-flash",
    );
  });

  it("enables thinking mode when DeepSeek client tools are declared", async () => {
    const searchCards = vi.fn().mockResolvedValue({ rows: [] });
    const library = createLibrary({ searchCards });
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "Done." }],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await askAssistant(
      "deepseek",
      "sk-test",
      [{ role: "user", content: "Search my cards and the web" }],
      undefined,
      library,
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
      reasoning?: { effort?: string };
      tools: Array<{ type: string; name?: string }>;
    };
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(body.tools.slice(0, 2)).toEqual([
      { type: "deepseek_web_search" },
      { type: "deepseek_read_url" },
    ]);
    expect(body.tools.some((tool) => tool.name === "search_cards")).toBe(true);
  });

  it("reports a failed response as a provider error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: "failed",
            error: { message: "Search unavailable" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(
      askAssistant("deepseek", "sk-test", [{ role: "user", content: "Hi" }]),
    ).rejects.toBeInstanceOf(AssistantProviderError);
  });
});

describe("buildTurnContent", () => {
  it("leaves plain turns untouched", () => {
    expect(buildTurnContent({ role: "user", content: "Hi" })).toBe("Hi");
  });

  it("appends attached file blocks", () => {
    const content = buildTurnContent({
      role: "user",
      content: "Summarize",
      attachments: [{ id: "f1", name: "notes.md", content: "# Notes" }],
    });
    expect(content).toBe(
      "Summarize\n\n--- Attached file: notes.md ---\n# Notes\n--- End of notes.md ---",
    );
  });

  it("drops a stored snapshot when library consent is off", () => {
    const turn: ChatTurn = {
      role: "user",
      content: "Explain this card",
      context: {
        kind: "review_card",
        noteId: "note-1",
        cardId: "card-1",
        deckId: null,
        label: "Card",
        snapshot: "Front: secret content",
      },
    };

    const stripped = withoutLibraryContext(turn);

    expect(stripped.context).toEqual({
      kind: "review_card",
      noteId: "note-1",
      cardId: "card-1",
      deckId: null,
      label: "Card",
    });
    expect(buildTurnContent(stripped)).not.toContain("secret content");
  });
});

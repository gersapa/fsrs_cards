import { describe, expect, it } from "vitest";

import {
  buildTurnContent,
  clampAssistantFontSize,
  createConversation,
  deriveConversationTitle,
  filterConversations,
  isAssistantMode,
  maskApiKey,
  normalizeConversations,
  sortConversations,
  type AssistantConversation,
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
});

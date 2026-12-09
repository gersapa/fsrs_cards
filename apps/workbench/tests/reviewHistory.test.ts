import { describe, expect, it } from "vitest";

import {
  formatHistoryDuration,
  formatHistoryIntervalSeconds,
  formatHistoryMemory,
  formatHistoryNo,
  formatHistoryRep,
  formatHistoryRetention,
  formatHistoryRetrievability,
  formatHistoryStudyDay,
  historyDateTimeParts,
  historyGradeLabel,
  historyNextDateTimeParts,
  historyRetentionSourceLabel,
  historyRetentionTitle,
  resolveReviewHistoryOpenShortcut,
  reviewShortcutOwnsTarget,
} from "../src/shell/reviewHistory";

const chord = {
  key: "h",
  code: "KeyH",
  altKey: true,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

describe("review history shortcut", () => {
  it("accepts plain Alt+H by key and by physical key", () => {
    expect(resolveReviewHistoryOpenShortcut(chord)).toBe(true);
    expect(resolveReviewHistoryOpenShortcut({ ...chord, key: "Unidentified" })).toBe(
      true,
    );
  });

  it("rejects missing or extra modifiers, repeats, IME, and AltGraph", () => {
    expect(resolveReviewHistoryOpenShortcut({ ...chord, altKey: false })).toBe(
      false,
    );
    expect(resolveReviewHistoryOpenShortcut({ ...chord, ctrlKey: true })).toBe(
      false,
    );
    expect(resolveReviewHistoryOpenShortcut({ ...chord, metaKey: true })).toBe(
      false,
    );
    expect(resolveReviewHistoryOpenShortcut({ ...chord, shiftKey: true })).toBe(
      false,
    );
    expect(resolveReviewHistoryOpenShortcut({ ...chord, repeat: true })).toBe(
      false,
    );
    expect(
      resolveReviewHistoryOpenShortcut({ ...chord, isComposing: true }),
    ).toBe(false);
    expect(resolveReviewHistoryOpenShortcut({ ...chord, altGraph: true })).toBe(
      false,
    );
    expect(
      resolveReviewHistoryOpenShortcut({ ...chord, key: "j", code: "KeyJ" }),
    ).toBe(false);
  });
});

describe("review history shortcut ownership", () => {
  const body = { kind: "body" } as unknown as Node;
  const documentElement = { kind: "html" } as unknown as Node;
  const owner = { body, documentElement } as unknown as Document;
  const inside = { kind: "inside" } as unknown as Node;
  const outside = { kind: "outside" } as unknown as Node;
  const root = {
    ownerDocument: owner,
    contains: (node: Node) => node === inside,
  } as unknown as Element;

  it("claims every target while Focus or Theater covers the shell", () => {
    expect(reviewShortcutOwnsTarget(null, outside, "theater")).toBe(true);
    expect(reviewShortcutOwnsTarget(root, outside, "focus")).toBe(true);
  });

  it("only claims targets inside the Review surface in normal mode", () => {
    expect(reviewShortcutOwnsTarget(root, inside, "normal")).toBe(true);
    expect(reviewShortcutOwnsTarget(root, outside, "normal")).toBe(false);
    expect(reviewShortcutOwnsTarget(root, body, "normal")).toBe(true);
    expect(reviewShortcutOwnsTarget(null, outside, "normal")).toBe(true);
  });
});

describe("review history formatting", () => {
  it("numbers repetitions and marks a failed evaluation", () => {
    expect(formatHistoryNo(0, 3)).toBe("1");
    expect(formatHistoryNo(4, 1)).toBe("5 (f)");
    expect(formatHistoryRep(5, 2)).toBe("5:2");
  });

  it("re-punctuates server study days without shifting them", () => {
    expect(formatHistoryStudyDay("2026-01-02")).toBe("2026.01.02");
    expect(formatHistoryStudyDay("2026-12-09")).toBe("2026.12.09");
    expect(formatHistoryStudyDay(null)).toBe("—");
    expect(formatHistoryStudyDay(undefined)).toBe("—");
    expect(formatHistoryStudyDay("")).toBe("—");
    expect(formatHistoryStudyDay("2026-1-2")).toBe("—");
    expect(formatHistoryStudyDay("not a date")).toBe("—");
  });

  it("renders the stored wall clock rather than the current timezone", () => {
    // 2026-12-04T10:15:45Z at +14:00 is the next day at 00:15:45.
    expect(historyDateTimeParts("2026-12-04T10:15:45Z", 840)).toEqual({
      date: "2026.12.05",
      time: "00:15:45",
      future: false,
    });
    // Single-digit months and days keep the same eight-digit date width.
    expect(historyDateTimeParts("2026-01-02T03:04:05Z", 0)).toEqual({
      date: "2026.01.02",
      time: "03:04:05",
      future: false,
    });
    expect(historyDateTimeParts("not a date", 0)).toBeNull();
  });

  it("formats intervals, memory, retention, and review time", () => {
    expect(formatHistoryMemory(2.345)).toBe("2.35");
    expect(formatHistoryMemory(null)).toBe("—");
    expect(formatHistoryRetrievability(0.9322)).toBe("93.22%");
    expect(formatHistoryRetrievability(null)).toBe("—");
    expect(formatHistoryDuration(12_400)).toBe("12.4s");
    expect(formatHistoryDuration(65_000)).toBe("1m 05s");
    expect(formatHistoryDuration(null)).toBe("—");
    expect(historyGradeLabel(1)).toBe("Again");
    expect(historyGradeLabel(4)).toBe("Easy");
  });

  it("formats desired retention and names where the setting came from", () => {
    expect(formatHistoryRetention(0.9)).toBe("90%");
    expect(formatHistoryRetention(0.855)).toBe("86%");
    expect(formatHistoryRetention(null)).toBe("—");
    expect(formatHistoryRetention(Number.NaN)).toBe("—");
    expect(historyRetentionSourceLabel("card")).toBe("card override");
    expect(historyRetentionSourceLabel("deck")).toBe("deck override");
    expect(historyRetentionSourceLabel("preset")).toBe("preset default");
    expect(historyRetentionSourceLabel("other")).toBe("unknown source");
    expect(historyRetentionSourceLabel(null)).toBe("unknown source");
    expect(historyRetentionTitle(0.9, "card", "next")).toContain(
      "Current desired retention",
    );
    expect(historyRetentionTitle(0.9, "preset", "review")).toContain(
      "when this review was graded",
    );
    expect(historyRetentionTitle(null, null, "next")).toContain("unavailable");
  });

  it("renders the Next due date with Future unless the step is short-term", () => {
    expect(historyNextDateTimeParts("2026-11-15T02:00:00Z", 0, false)).toEqual({
      date: "2026.11.15",
      time: "Future",
      future: true,
    });
    expect(historyNextDateTimeParts("2026-11-15T02:00:00Z", 0, true)).toEqual({
      date: "2026.11.15",
      time: "02:00:00",
      future: false,
    });
    expect(historyNextDateTimeParts("not a date", 0, false)).toBeNull();
  });

  it("formats scheduled intervals in minutes, hours, or days", () => {
    expect(formatHistoryIntervalSeconds(null)).toBe("—");
    expect(formatHistoryIntervalSeconds(0)).toBe("1m");
    expect(formatHistoryIntervalSeconds(600)).toBe("10m");
    expect(formatHistoryIntervalSeconds(3_600)).toBe("1.0h");
    expect(formatHistoryIntervalSeconds(5_400)).toBe("1.5h");
    expect(formatHistoryIntervalSeconds(15_120)).toBe("4.2h");
    expect(formatHistoryIntervalSeconds(86_400)).toBe("1 day");
    expect(formatHistoryIntervalSeconds(172_800)).toBe("2 days");
  });
});

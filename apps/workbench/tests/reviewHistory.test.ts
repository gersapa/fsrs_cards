import { describe, expect, it } from "vitest";

import {
  formatHistoryDateTime,
  formatHistoryDuration,
  formatHistoryIntervalSeconds,
  formatHistoryMemory,
  formatHistoryNextDateTime,
  formatHistoryNo,
  formatHistoryRep,
  formatHistoryRetrievability,
  historyGradeLabel,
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

  it("renders the stored wall clock rather than the current timezone", () => {
    // 2026-12-04T10:15:45Z at +14:00 is the next day at 00:15:45.
    expect(formatHistoryDateTime("2026-12-04T10:15:45Z", 840)).toBe(
      "2026.12.5/00:15:45",
    );
    expect(formatHistoryDateTime("not a date", 0)).toBe("—");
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

  it("renders the Next due date with Future unless the step is short-term", () => {
    expect(
      formatHistoryNextDateTime("2026-11-15T02:00:00Z", 0, false),
    ).toBe("2026.11.15/Future");
    expect(
      formatHistoryNextDateTime("2026-11-15T02:00:00Z", 0, true),
    ).toBe("2026.11.15/02:00:00");
    expect(formatHistoryNextDateTime("not a date", 0, false)).toBe("—");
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

import { describe, expect, it } from "vitest";

import {
  resolveReviewBuryShortcut,
  resolveReviewCopyShortcut,
  resolveReviewHistoryShortcut,
} from "../src/panels/review/reviewShortcuts";

const base = {
  key: "b",
  code: "KeyB",
  altKey: true,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

describe("review bury shortcut", () => {
  it("accepts Alt+B by key and by physical key", () => {
    expect(resolveReviewBuryShortcut(base)).toBe(true);
    // macOS Option+B reports "∫" as the key; the physical key stays KeyB.
    expect(resolveReviewBuryShortcut({ ...base, key: "∫" })).toBe(true);
    expect(resolveReviewBuryShortcut({ ...base, key: "Unidentified" })).toBe(
      true,
    );
  });

  it("rejects missing or extra modifiers, repeats, IME, and AltGraph", () => {
    expect(resolveReviewBuryShortcut({ ...base, altKey: false })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, ctrlKey: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, metaKey: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, shiftKey: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, repeat: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, isComposing: true })).toBe(
      false,
    );
    expect(resolveReviewBuryShortcut({ ...base, altGraph: true })).toBe(false);
    expect(
      resolveReviewBuryShortcut({ ...base, key: "x", code: "KeyX" }),
    ).toBe(false);
  });

  it("lets typing, media, dialog, and menu targets keep the key", () => {
    const keepsKey = { closest: () => ({}) } as unknown as Element;
    expect(resolveReviewBuryShortcut({ ...base, target: keepsKey })).toBe(
      false,
    );
    const plain = { closest: () => null } as unknown as Element;
    expect(resolveReviewBuryShortcut({ ...base, target: plain })).toBe(true);
    expect(resolveReviewBuryShortcut({ ...base, target: null })).toBe(true);
  });
});

const historyBase = {
  key: "ArrowLeft",
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  peeking: false,
  revealed: false,
  paused: false,
  ratingKeys: { 1: "1", 2: "2", 3: "3", 4: "4" },
};

describe("review history shortcut", () => {
  it("walks older on the question side, answer side, pause, and peek", () => {
    expect(resolveReviewHistoryShortcut(historyBase)).toBe("older");
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, revealed: true }),
    ).toBe("older");
    expect(
      resolveReviewHistoryShortcut({
        ...historyBase,
        revealed: true,
        paused: true,
      }),
    ).toBe("older");
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, peeking: true }),
    ).toBe("older");
  });

  it("walks newer only while peeking", () => {
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, key: "ArrowRight" }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({
        ...historyBase,
        key: "ArrowRight",
        peeking: true,
      }),
    ).toBe("newer");
  });

  it("rejects modifiers, repeats, IME, AltGraph, and kept targets", () => {
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, altKey: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, ctrlKey: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, metaKey: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, shiftKey: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, repeat: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, isComposing: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, altGraph: true }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, key: "x" }),
    ).toBeNull();
    const keepsKey = { closest: () => ({}) } as unknown as Element;
    expect(
      resolveReviewHistoryShortcut({ ...historyBase, target: keepsKey }),
    ).toBeNull();
  });

  it("lets a configured arrow rating key win on the live answer side", () => {
    const ratingKeys = { 1: "ArrowLeft", 2: "2", 3: "3", 4: "4" };
    expect(
      resolveReviewHistoryShortcut({
        ...historyBase,
        ratingKeys,
        revealed: true,
      }),
    ).toBeNull();
    expect(
      resolveReviewHistoryShortcut({
        ...historyBase,
        ratingKeys,
        revealed: false,
      }),
    ).toBe("older");
    expect(
      resolveReviewHistoryShortcut({
        ...historyBase,
        ratingKeys,
        revealed: true,
        paused: true,
      }),
    ).toBe("older");
    expect(
      resolveReviewHistoryShortcut({
        ...historyBase,
        ratingKeys,
        revealed: true,
        peeking: true,
      }),
    ).toBe("older");
  });
});

const copyBase = {
  key: "c",
  code: "KeyC",
  ctrlKey: true,
  metaKey: false,
  altKey: true,
  shiftKey: false,
};

describe("review copy shortcut", () => {
  it("accepts Alt+C and Ctrl/Cmd+Alt+C by key and by physical key", () => {
    expect(
      resolveReviewCopyShortcut({
        ...copyBase,
        ctrlKey: false,
        metaKey: false,
      }),
    ).toBe(true);
    expect(resolveReviewCopyShortcut(copyBase)).toBe(true);
    expect(
      resolveReviewCopyShortcut({
        ...copyBase,
        ctrlKey: false,
        metaKey: true,
      }),
    ).toBe(true);
    // Windows/WebView2 can report an AltGr character for Ctrl+Alt+C.
    expect(resolveReviewCopyShortcut({ ...copyBase, key: "©" })).toBe(true);
    expect(
      resolveReviewCopyShortcut({ ...copyBase, key: "Unidentified" }),
    ).toBe(true);
  });

  it("keeps the chord when Windows reports Ctrl+Alt as AltGraph", () => {
    expect(resolveReviewCopyShortcut({ ...copyBase, altGraph: true })).toBe(
      true,
    );
  });

  it("rejects missing Alt, extra modifiers, repeats, IME, and prevented events", () => {
    expect(resolveReviewCopyShortcut({ ...copyBase, altKey: false })).toBe(
      false,
    );
    expect(resolveReviewCopyShortcut({ ...copyBase, shiftKey: true })).toBe(
      false,
    );
    expect(resolveReviewCopyShortcut({ ...copyBase, repeat: true })).toBe(
      false,
    );
    expect(resolveReviewCopyShortcut({ ...copyBase, isComposing: true })).toBe(
      false,
    );
    expect(
      resolveReviewCopyShortcut({ ...copyBase, defaultPrevented: true }),
    ).toBe(false);
    expect(
      resolveReviewCopyShortcut({ ...copyBase, key: "x", code: "KeyX" }),
    ).toBe(false);
  });

  it("lets typing, dialog, and menu targets keep the key", () => {
    const keepsKey = { closest: () => ({}) } as unknown as Element;
    expect(resolveReviewCopyShortcut({ ...copyBase, target: keepsKey })).toBe(
      false,
    );
    const plain = { closest: () => null } as unknown as Element;
    expect(resolveReviewCopyShortcut({ ...copyBase, target: plain })).toBe(
      true,
    );
    expect(resolveReviewCopyShortcut({ ...copyBase, target: null })).toBe(true);
  });
});

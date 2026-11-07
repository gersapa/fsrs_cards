import { describe, expect, it, vi } from "vitest";

import {
  HISTORY_SELECT_ALL_EXCLUDE,
  isHistorySelectAll,
  type HistoryShortcutInput,
} from "../src/panels/history/historyShortcuts";

const base: HistoryShortcutInput = {
  key: "a",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
};

describe("session history select-all shortcut", () => {
  it("matches Ctrl+A and Cmd+A", () => {
    expect(isHistorySelectAll(base)).toBe(true);
    expect(isHistorySelectAll({ ...base, ctrlKey: false, metaKey: true })).toBe(
      true,
    );
  });

  it("rejects other keys, missing modifiers, and Alt chords", () => {
    expect(isHistorySelectAll({ ...base, key: "b" })).toBe(false);
    expect(isHistorySelectAll({ ...base, key: "A" })).toBe(true);
    expect(isHistorySelectAll({ ...base, ctrlKey: false })).toBe(false);
    expect(isHistorySelectAll({ ...base, altKey: true })).toBe(false);
  });

  it("rejects repeats, composition, and events another handler consumed", () => {
    expect(isHistorySelectAll({ ...base, repeat: true })).toBe(false);
    expect(isHistorySelectAll({ ...base, isComposing: true })).toBe(false);
    expect(isHistorySelectAll({ ...base, defaultPrevented: true })).toBe(false);
  });

  it("leaves text entry, menus, and dialogs to native select-all", () => {
    const closest = vi.fn(() => ({}) as Element);
    const target = { closest } as unknown as Element;
    expect(isHistorySelectAll({ ...base, target })).toBe(false);
    expect(closest).toHaveBeenCalledWith(HISTORY_SELECT_ALL_EXCLUDE);
    expect(HISTORY_SELECT_ALL_EXCLUDE).not.toContain("button");
  });

  it("still selects from header and toolbar buttons", () => {
    const target = { closest: () => null } as unknown as Element;
    expect(isHistorySelectAll({ ...base, target })).toBe(true);
  });

  it("is inert while a modal dialog is open", () => {
    const ownerDocument = {
      querySelector: () => ({}),
    } as unknown as Document;
    expect(isHistorySelectAll({ ...base, ownerDocument })).toBe(false);

    const noDialog = {
      querySelector: () => null,
    } as unknown as Document;
    expect(isHistorySelectAll({ ...base, ownerDocument: noDialog })).toBe(true);
  });
});

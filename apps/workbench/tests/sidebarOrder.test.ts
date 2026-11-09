import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DECK_SIDEBAR_ORDER_STORAGE,
  DEFAULT_SIDEBAR_ORDER,
  loadSidebarOrder,
  moveSidebarSection,
  normalizeSidebarOrder,
  saveSidebarOrder,
  shiftSidebarSection,
} from "../src/shell/sidebarOrder";
import {
  SIDEBAR_SECTION_ORDER,
  type SidebarSectionId,
} from "../src/shell/sidebarStack";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
}

const CUSTOM = ["today", "pinned", "decks", "tags"] as const;

describe("deck sidebar section order", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to the canonical order", () => {
    expect(DEFAULT_SIDEBAR_ORDER).toEqual([...SIDEBAR_SECTION_ORDER]);
    expect(normalizeSidebarOrder(undefined)).toEqual([...DEFAULT_SIDEBAR_ORDER]);
  });

  it("keeps a stored order and repairs duplicates and unknown ids", () => {
    expect(normalizeSidebarOrder([...CUSTOM])).toEqual([...CUSTOM]);
    expect(
      normalizeSidebarOrder(["today", "mystery", "decks", "today"]),
    ).toEqual(["today", "decks", "pinned", "tags"]);
  });

  it("rejects non-array values", () => {
    expect(normalizeSidebarOrder({ order: CUSTOM })).toEqual([
      ...DEFAULT_SIDEBAR_ORDER,
    ]);
    expect(normalizeSidebarOrder(null)).toEqual([...DEFAULT_SIDEBAR_ORDER]);
  });

  it("loads and saves the normalized order under its own key", () => {
    const storage = fakeStorage();
    saveSidebarOrder([...CUSTOM], storage as unknown as Storage);
    expect(storage.values.get(DECK_SIDEBAR_ORDER_STORAGE)).toBe(
      JSON.stringify([...CUSTOM]),
    );
    expect(loadSidebarOrder(storage as unknown as Storage)).toEqual([...CUSTOM]);
  });

  it("falls back when storage is absent, malformed, or unavailable", () => {
    expect(loadSidebarOrder(null)).toEqual([...DEFAULT_SIDEBAR_ORDER]);
    expect(
      loadSidebarOrder(
        fakeStorage({
          [DECK_SIDEBAR_ORDER_STORAGE]: "not-json",
        }) as unknown as Storage,
      ),
    ).toEqual([...DEFAULT_SIDEBAR_ORDER]);
    expect(
      loadSidebarOrder(
        fakeStorage({
          [DECK_SIDEBAR_ORDER_STORAGE]: JSON.stringify({ order: CUSTOM }),
        }) as unknown as Storage,
      ),
    ).toEqual([...DEFAULT_SIDEBAR_ORDER]);

    const blocked = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    expect(loadSidebarOrder(blocked as unknown as Storage)).toEqual([
      ...DEFAULT_SIDEBAR_ORDER,
    ]);
    expect(() =>
      saveSidebarOrder([...CUSTOM], blocked as unknown as Storage),
    ).not.toThrow();
  });

  it("reads localStorage by default", () => {
    const storage = fakeStorage({
      [DECK_SIDEBAR_ORDER_STORAGE]: JSON.stringify([...CUSTOM]),
    });
    vi.stubGlobal("localStorage", storage);
    expect(loadSidebarOrder()).toEqual([...CUSTOM]);

    saveSidebarOrder(["decks", "pinned", "tags", "today"]);
    expect(storage.values.get(DECK_SIDEBAR_ORDER_STORAGE)).toBe(
      JSON.stringify(["decks", "pinned", "tags", "today"]),
    );
  });

  it("moves a section before or after another", () => {
    const order = [...SIDEBAR_SECTION_ORDER];
    expect(moveSidebarSection(order, "today", "pinned", "before")).toEqual([
      "today",
      "pinned",
      "decks",
      "tags",
    ]);
    expect(moveSidebarSection(order, "pinned", "tags", "after")).toEqual([
      "decks",
      "tags",
      "pinned",
      "today",
    ]);
    expect(moveSidebarSection(order, "pinned", "pinned", "before")).toEqual(
      order,
    );
    expect(
      moveSidebarSection(
        order,
        "pinned",
        "mystery" as SidebarSectionId,
        "after",
      ),
    ).toEqual(order);
  });

  it("shifts a section one place and stops at the ends", () => {
    const order = [...SIDEBAR_SECTION_ORDER];
    expect(shiftSidebarSection(order, "tags", -1)).toEqual([
      "pinned",
      "tags",
      "decks",
      "today",
    ]);
    expect(shiftSidebarSection(order, "pinned", 1)).toEqual([
      "decks",
      "pinned",
      "tags",
      "today",
    ]);
    expect(shiftSidebarSection(order, "pinned", -1)).toEqual(order);
    expect(shiftSidebarSection(order, "today", 1)).toEqual(order);
  });
});

import { describe, expect, it } from "vitest";

import {
  computeRowWindow,
  DEFAULT_OVERSCAN,
  DEFAULT_ROW_HEIGHT,
  rovingIndexForWindow,
  scrollTopForRow,
  type RowWindowInput,
} from "../src/panels/browse/rowWindow";

const base: RowWindowInput = {
  scrollTop: 0,
  viewportHeight: 600,
  headerHeight: 30,
  rowHeight: 24,
  count: 1000,
};

function invariant(input: RowWindowInput): void {
  const window = computeRowWindow(input);
  const rowHeight =
    Number.isFinite(input.rowHeight) && input.rowHeight > 0
      ? input.rowHeight
      : DEFAULT_ROW_HEIGHT;
  const count =
    Number.isFinite(input.count) && input.count > 0
      ? Math.floor(input.count)
      : 0;
  expect(
    window.topPad + (window.end - window.start) * rowHeight + window.bottomPad,
  ).toBeCloseTo(count * rowHeight, 6);
}

describe("computeRowWindow", () => {
  it("renders every row when the page fits the viewport", () => {
    const window = computeRowWindow({ ...base, count: 5 });
    expect(window).toEqual({
      start: 0,
      end: 5,
      topPad: 0,
      bottomPad: 0,
    });
  });

  it("renders nothing at all for an empty page", () => {
    expect(computeRowWindow({ ...base, count: 0 })).toEqual({
      start: 0,
      end: 0,
      topPad: 0,
      bottomPad: 0,
    });
  });

  it("always keeps at least one row when count > 0", () => {
    const window = computeRowWindow({
      ...base,
      viewportHeight: 20,
      headerHeight: 30,
    });
    expect(window.start).toBe(0);
    expect(window.end).toBeGreaterThanOrEqual(1);
  });

  it("windows the middle of a long page with overscan on both sides", () => {
    // Row 500 spans content y [12000, 12024); the header covers the first
    // 30 px of the scrollport. Scroll to row 500 exactly.
    const scrollTop = 500 * 24;
    const window = computeRowWindow({ ...base, scrollTop });
    expect(window.start).toBe(500 - DEFAULT_OVERSCAN);
    expect(window.topPad).toBe(window.start * 24);
    // 570 px of row space: 24 rows, rounded up, plus overscan.
    expect(window.end - window.start).toBeGreaterThan(20);
    expect(window.end).toBeLessThanOrEqual(1000);
    expect(window.bottomPad).toBe((1000 - window.end) * 24);
    invariant({ ...base, scrollTop });
  });

  it("clamps overscan at both ends", () => {
    const top = computeRowWindow({ ...base, scrollTop: 0 });
    expect(top.start).toBe(0);
    expect(top.topPad).toBe(0);

    const bottom = computeRowWindow({ ...base, scrollTop: 999 * 24 });
    expect(bottom.end).toBe(1000);
    expect(bottom.bottomPad).toBe(0);
    expect(bottom.start).toBeLessThan(1000);
  });

  it("accepts fractional row heights and keeps spacers consistent", () => {
    const input = { ...base, rowHeight: 24.5, scrollTop: 1000 };
    const window = computeRowWindow(input);
    expect(Number.isInteger(window.start)).toBe(true);
    expect(Number.isInteger(window.end)).toBe(true);
    expect(window.topPad).toBeCloseTo(window.start * 24.5, 6);
    expect(window.bottomPad).toBeCloseTo((1000 - window.end) * 24.5, 6);
    invariant(input);
  });

  it("sanitizes non-finite and negative metrics", () => {
    const window = computeRowWindow({
      scrollTop: Number.NaN,
      viewportHeight: -50,
      headerHeight: Number.POSITIVE_INFINITY,
      rowHeight: 0,
      count: 10,
      overscan: Number.NaN,
    });
    expect(window.start).toBe(0);
    expect(window.end).toBe(1);
    expect(window.topPad).toBe(0);
    expect(window.bottomPad).toBe(9 * DEFAULT_ROW_HEIGHT);
  });

  it("treats a negative count as empty", () => {
    expect(
      computeRowWindow({ ...base, count: -3, scrollTop: 400 }),
    ).toEqual({ start: 0, end: 0, topPad: 0, bottomPad: 0 });
  });
});

describe("scrollTopForRow", () => {
  const reveal = {
    count: 1000,
    rowHeight: 24,
    viewportHeight: 600,
    headerHeight: 30,
    currentScrollTop: 5000,
  };

  it("leaves the scroll alone when the row is already visible", () => {
    // Rows 209..232 are visible at 5000; row 215 is inside.
    expect(scrollTopForRow({ ...reveal, index: 215 })).toBe(5000);
  });

  it("reveals a row above the viewport at the top", () => {
    expect(scrollTopForRow({ ...reveal, index: 100 })).toBe(2400);
  });

  it("reveals a row below the viewport at the bottom edge", () => {
    // Available = 570; row 250 bottom is 6024 -> 6024 - 570.
    expect(scrollTopForRow({ ...reveal, index: 250 })).toBe(5454);
  });

  it("aligns a row to the top with 'start'", () => {
    expect(scrollTopForRow({ ...reveal, index: 250, align: "start" })).toBe(
      6000,
    );
  });

  it("clamps a short result to its scrollable range", () => {
    const window = {
      index: 0,
      count: 3,
      rowHeight: 24,
      viewportHeight: 600,
      headerHeight: 30,
      currentScrollTop: 900,
    };
    expect(scrollTopForRow(window)).toBe(0);
    expect(scrollTopForRow({ ...window, index: 99 })).toBe(0);
  });

  it("clamps to the last row at the end of a long page", () => {
    const maxScroll = 1000 * 24 - (600 - 30);
    expect(scrollTopForRow({ ...reveal, index: 999 })).toBe(maxScroll);
    expect(scrollTopForRow({ ...reveal, index: 5000 })).toBe(maxScroll);
  });

  it("handles an empty page and non-finite input", () => {
    expect(scrollTopForRow({ ...reveal, index: 4, count: 0 })).toBe(0);
    expect(
      scrollTopForRow({ ...reveal, index: Number.NaN, currentScrollTop: -1 }),
    ).toBe(0);
  });
});

describe("rovingIndexForWindow", () => {
  it("keeps the logical roving row when it is rendered", () => {
    expect(
      rovingIndexForWindow({
        rovingIndex: 12,
        start: 8,
        end: 20,
        count: 100,
      }),
    ).toBe(12);
  });

  it("falls back to the window edge when the roving row scrolled away", () => {
    expect(
      rovingIndexForWindow({
        rovingIndex: 2,
        start: 40,
        end: 60,
        count: 100,
      }),
    ).toBe(40);
    expect(
      rovingIndexForWindow({
        rovingIndex: 90,
        start: 40,
        end: 60,
        count: 100,
      }),
    ).toBe(59);
  });

  it("returns -1 only for an empty page", () => {
    expect(
      rovingIndexForWindow({ rovingIndex: 0, start: 0, end: 0, count: 0 }),
    ).toBe(-1);
    expect(
      rovingIndexForWindow({
        rovingIndex: Number.NaN,
        start: Number.NaN,
        end: Number.NaN,
        count: 5,
      }),
    ).toBe(0);
  });
});

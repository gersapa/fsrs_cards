import { describe, expect, it } from "vitest";

import {
  columnHiddenByWidth,
  deckGridTemplate,
  DUE_COLUMN_MIN_WIDTH,
  effectiveDeckColumns,
  LEARN_COLUMN_MIN_WIDTH,
  NEW_COLUMN_MIN_WIDTH,
} from "../src/shell/deckColumns";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  type DeckColumns,
} from "../src/shell/layout/schema";

const ALL_ON: DeckColumns = { new: true, learn: true, due: true };

describe("deckGridTemplate", () => {
  it("sizes count tracks to their header labels", () => {
    expect(deckGridTemplate(ALL_ON)).toBe(
      "minmax(0, 160px) 28px 30px 28px",
    );
    expect(deckGridTemplate({ new: false, learn: true, due: true })).toBe(
      "minmax(0, 160px) 30px 28px",
    );
    expect(deckGridTemplate({ new: true, learn: false, due: false })).toBe(
      "minmax(0, 160px) 28px",
    );
    expect(deckGridTemplate({ new: false, learn: false, due: false })).toBe(
      "minmax(0, 160px)",
    );
  });
});

describe("effectiveDeckColumns", () => {
  it("shows every enabled column at the default width", () => {
    expect(effectiveDeckColumns(ALL_ON, DEFAULT_SIDEBAR_WIDTH)).toEqual(ALL_ON);
  });

  it("drops columns in the order Learn, then New, then Due", () => {
    expect(effectiveDeckColumns(ALL_ON, LEARN_COLUMN_MIN_WIDTH - 1)).toEqual({
      new: true,
      learn: false,
      due: true,
    });
    expect(effectiveDeckColumns(ALL_ON, NEW_COLUMN_MIN_WIDTH - 1)).toEqual({
      new: false,
      learn: false,
      due: true,
    });
    expect(effectiveDeckColumns(ALL_ON, DUE_COLUMN_MIN_WIDTH - 1)).toEqual({
      new: false,
      learn: false,
      due: false,
    });
  });

  it("shows only deck names at the minimum sidebar width", () => {
    expect(effectiveDeckColumns(ALL_ON, MIN_SIDEBAR_WIDTH)).toEqual({
      new: false,
      learn: false,
      due: false,
    });
  });

  it("never shows a column the user switched off", () => {
    const columns: DeckColumns = { new: true, learn: false, due: true };
    expect(effectiveDeckColumns(columns, DEFAULT_SIDEBAR_WIDTH)).toEqual(columns);
    expect(effectiveDeckColumns(columns, MIN_SIDEBAR_WIDTH)).toEqual({
      new: false,
      learn: false,
      due: false,
    });
  });

  it("treats a missing width as the default width", () => {
    expect(effectiveDeckColumns(ALL_ON, Number.NaN)).toEqual(ALL_ON);
  });

  it("marks a switched-on column hidden by width", () => {
    const effective = effectiveDeckColumns(ALL_ON, MIN_SIDEBAR_WIDTH);
    expect(columnHiddenByWidth(ALL_ON, effective, "learn")).toBe(true);
    expect(columnHiddenByWidth({ ...ALL_ON, due: false }, effective, "due")).toBe(
      false,
    );
    expect(
      columnHiddenByWidth(ALL_ON, effectiveDeckColumns(ALL_ON, 600), "learn"),
    ).toBe(false);
  });
});

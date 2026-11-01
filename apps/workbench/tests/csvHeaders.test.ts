import { describe, expect, it } from "vitest";

import { parseCsvHeaders } from "../src/panels/transfer/csvHeaders";

describe("parseCsvHeaders", () => {
  it("parses comma-separated headers", () => {
    expect(parseCsvHeaders("front,back\nQ,A\n", ",")).toEqual(["front", "back"]);
  });

  it("parses tab-separated headers", () => {
    expect(parseCsvHeaders("front\tback\nQ\tA", "\t")).toEqual(["front", "back"]);
  });

  it("handles quoted headers and embedded delimiters", () => {
    expect(parseCsvHeaders('"front","back, long"\nQ,A', ",")).toEqual([
      "front",
      "back, long",
    ]);
  });

  it("handles quoted newlines in the header row", () => {
    expect(parseCsvHeaders('"front","back\ncontinued",tags', ",")).toEqual([
      "front",
      "back\ncontinued",
      "tags",
    ]);
  });

  it("returns no headers for empty or whitespace input", () => {
    expect(parseCsvHeaders("", ",")).toEqual([]);
    expect(parseCsvHeaders("   \n", ",")).toEqual([]);
  });
});

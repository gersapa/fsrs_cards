/**
 * The shared comma tag-list grammar.
 *
 * Keep this table in sync with
 * apps/api/tests/unit/import_export/test_tag_list.py.
 */

import { describe, expect, it } from "vitest";

import {
  canonicalTagList,
  formatTagList,
  parseTagList,
  sameTagList,
} from "../src/tags/tagList";

describe("parseTagList", () => {
  it.each([
    ["", []],
    ["   ", []],
    ["a", ["a"]],
    ["  a  ", ["a"]],
    ["a, b, c", ["a", "b", "c"]],
    ["a,b", ["a", "b"]],
    ["a,,b", ["a", "b"]],
    [",a,", ["a"]],
    ['a, "b,c", d', ["a", "b,c", "d"]],
    ['a, "d""e"', ["a", 'd"e']],
    ['"a,b"', ["a,b"]],
    ['"b"x', ["bx"]],
    ['a, "unterminated', ["a", "unterminated"]],
    ["n::ested", ["n::ested"]],
    ['"a|b"', ["a|b"]],
    ['"a\tb"', ["a\tb"]],
    ["a,\tb", ["a", "b"]],
  ])("parses %j", (raw, expected) => {
    expect(parseTagList(raw)).toEqual(expected);
  });
});

describe("formatTagList", () => {
  it.each([
    [[], ""],
    [["a"], "a"],
    [["a", "b"], "a, b"],
    [["a", "b,c"], 'a, "b,c"'],
    [["a", 'd"e'], 'a, "d""e"'],
    [["n::ested"], "n::ested"],
    [["a|b"], "a|b"],
    [["", "  ", "a"], "a"],
  ])("formats %j", (tags, expected) => {
    expect(formatTagList(tags)).toBe(expected);
  });

  it.each([
    ["a"],
    ["a", "b,c"],
    ["a", 'say "hi"'],
    ["a", 'both, and "quoted"'],
    ["medicine::cardiology", "high yield, boards"],
    ["a|b", "c\td"],
  ])("round-trips %j", (...tags) => {
    expect(parseTagList(formatTagList(tags))).toEqual(tags);
  });
});

describe("canonicalTagList", () => {
  it("lowercases, trims, dedupes, and sorts like the backend", () => {
    expect(canonicalTagList([" Microbiology ", "boards", "BOARDS"])).toEqual([
      "boards",
      "microbiology",
    ]);
  });

  it("normalizes to NFC", () => {
    expect(canonicalTagList(["é"])).toEqual(["é"]);
  });
});

describe("sameTagList", () => {
  it.each([
    [["Microbiology"], ["microbiology"], true],
    [["a", "b"], ["b", "a"], true],
    [["a", "a"], ["a"], true],
    [["a"], ["b"], false],
    [["a", "b"], ["a"], false],
  ])("compares %j with %j as %s", (left, right, expected) => {
    expect(sameTagList(left, right)).toBe(expected);
  });
});

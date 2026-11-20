/**
 * The shared comma tag-list grammar.
 *
 * Keep this table in sync with
 * apps/api/tests/unit/import_export/test_tag_list.py.
 */

import { describe, expect, it } from "vitest";

import { formatTagList, parseTagList } from "../src/tags/tagList";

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

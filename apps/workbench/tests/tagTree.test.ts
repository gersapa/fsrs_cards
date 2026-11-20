import { describe, expect, it } from "vitest";

import { buildTagTree } from "../src/shell/tagTree";

describe("tag tree", () => {
  it("builds a hierarchy and rolls up note counts", () => {
    const tree = buildTagTree([
      { name: "physiology", note_count: 2 },
      { name: "physiology::cardio", note_count: 3 },
      { name: "physiology::cardio::ecg", note_count: 1 },
      { name: "other", note_count: 4 },
    ]);

    expect(tree.map((node) => node.segment)).toEqual(["other", "physiology"]);
    const physiology = tree[1]!;
    expect(physiology.own).toBe(2);
    expect(physiology.total).toBe(6);
    expect(physiology.children[0]!.path).toBe("physiology::cardio");
    expect(physiology.children[0]!.total).toBe(4);
    expect(physiology.children[0]!.children[0]!.total).toBe(1);
  });

  it("returns an empty tree for no tags", () => {
    expect(buildTagTree([])).toEqual([]);
  });

  it("keeps the whole collection, including tags beyond the old 300 cap", () => {
    const tags = Array.from({ length: 360 }, (_, index) => ({
      name: `uworld::topic::t${String(index).padStart(3, "0")}`,
      note_count: 1,
    }));
    const tree = buildTagTree(tags);
    expect(tree).toHaveLength(1);
    expect(tree[0]!.segment).toBe("uworld");
    expect(tree[0]!.children[0]!.segment).toBe("topic");
    expect(tree[0]!.children[0]!.children).toHaveLength(360);
    expect(tree[0]!.total).toBe(360);
    expect(tree[0]!.children[0]!.total).toBe(360);
  });

  it("builds a large library without dropping or double-counting tags", () => {
    const tags = Array.from({ length: 5000 }, (_, index) => ({
      name: `root${index % 20}::branch${index % 100}::leaf${index}`,
      note_count: 2,
    }));
    const tree = buildTagTree(tags);
    expect(tree).toHaveLength(20);
    expect(tree.reduce((sum, node) => sum + node.total, 0)).toBe(10000);
    expect(
      tree.every((node) => node.children.every((child) => child.children.length >= 1)),
    ).toBe(true);
  });
});

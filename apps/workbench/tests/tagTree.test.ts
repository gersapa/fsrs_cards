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
});

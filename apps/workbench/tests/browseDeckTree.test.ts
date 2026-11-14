import { describe, expect, it } from "vitest";

import { buildDeckTree } from "../src/panels/browse/browseDeckTree";

describe("browse deck tree", () => {
  it("returns no roots for no paths", () => {
    expect(buildDeckTree([])).toEqual([]);
  });

  it("builds sorted roots and children from nested paths", () => {
    const tree = buildDeckTree([
      "B::Two",
      "A::C::Deep",
      "A",
      "A::B",
      "B",
    ]);

    expect(tree.map((node) => node.segment)).toEqual(["A", "B"]);
    expect(tree[0]).toMatchObject({ segment: "A", path: "A" });
    expect(tree[0]!.children.map((node) => node.segment)).toEqual(["B", "C"]);
    expect(tree[0]!.children[1]!.children[0]).toMatchObject({
      segment: "Deep",
      path: "A::C::Deep",
    });
    expect(tree[1]!.children.map((node) => node.segment)).toEqual(["Two"]);
  });

  it("does not duplicate shared prefixes or repeated paths", () => {
    const tree = buildDeckTree(["A::B", "A::B", "A"]);

    expect(tree).toHaveLength(1);
    expect(tree[0]!.children).toHaveLength(1);
    expect(tree[0]!.children[0]).toMatchObject({
      segment: "B",
      path: "A::B",
    });
  });
});

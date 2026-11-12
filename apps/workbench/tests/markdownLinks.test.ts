import { describe, expect, it } from "vitest";

import {
  backspaceDeletion,
  deleteKeyDeletion,
  displayLabel,
  expandSelectionDeletion,
  findMarkdownLinks,
  linkAtPoint,
  renderedLinks,
  selectionRevealsLink,
} from "../src/noteEditor/markdownLinks";

const MEDIA = "media:018f0000-0000-7000-8000-000000000001";

describe("findMarkdownLinks", () => {
  it("finds inline links and their ranges", () => {
    const text = "A [man](https://example.com) comes";
    const [link] = findMarkdownLinks(text);
    expect(link).toMatchObject({
      label: "man",
      target: "https://example.com",
      isImage: false,
    });
    expect(text.slice(link!.from, link!.to)).toBe("[man](https://example.com)");
    expect(text.slice(link!.labelFrom, link!.labelTo)).toBe("man");
  });

  it("finds media links", () => {
    expect(findMarkdownLinks(`[the diagram](${MEDIA})`)[0]).toMatchObject({
      label: "the diagram",
      target: MEDIA,
    });
  });

  it("handles multiple and adjacent links", () => {
    const links = findMarkdownLinks("[a](https://a)[b](https://b)");
    expect(links.map((link) => link.label)).toEqual(["a", "b"]);
    expect(links[1]!.from).toBe(links[0]!.to);
  });

  it("balances brackets, parentheses, angles, escapes, and titles", () => {
    const links = findMarkdownLinks(
      '[a [b] c](https://e.com/a(b)c "title") and [x](<https://e.com/a b>)',
    );
    expect(links[0]).toMatchObject({
      label: "a [b] c",
      target: "https://e.com/a(b)c",
    });
    expect(links[1]).toMatchObject({
      label: "x",
      target: "https://e.com/a b",
    });
  });

  it("does not close a label on an escaped bracket", () => {
    const [link] = findMarkdownLinks("[a \\] b](https://e.com)");
    expect(link?.label).toBe("a \\] b");
    expect(displayLabel(link!.label)).toBe("a ] b");
  });

  it("returns images but not reference links or autolinks", () => {
    const links = findMarkdownLinks(
      "![alt](media:x) [ref][id] <https://e.com> [shortcut]",
    );
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ isImage: true, target: "media:x" });
  });

  it("ignores links inside code spans and fenced code", () => {
    expect(
      findMarkdownLinks("`[x](https://e.com)` and [y](https://e.com)"),
    ).toHaveLength(1);
    expect(
      findMarkdownLinks("```\n[x](https://e.com)\n```\n[y](https://e.com)"),
    ).toHaveLength(1);
    expect(
      findMarkdownLinks("~~~md\n[x](https://e.com)\n~~~"),
    ).toHaveLength(0);
  });

  it("ignores malformed and unterminated links", () => {
    expect(findMarkdownLinks("[x](https://e.com")).toHaveLength(0);
    expect(findMarkdownLinks("[x] (https://e.com)")).toHaveLength(0);
    expect(findMarkdownLinks("[](https://e.com)")).toHaveLength(0);
    expect(findMarkdownLinks("[x]()")).toHaveLength(0);
  });
});

describe("link selection rules", () => {
  const text = "before [man](https://e.com) after";
  const links = findMarkdownLinks(text);
  const link = links[0]!;

  it("reveals only a caret strictly inside the link", () => {
    expect(selectionRevealsLink(link, [{ from: link.from, to: link.from }])).toBe(
      false,
    );
    expect(
      selectionRevealsLink(link, [{ from: link.labelFrom, to: link.labelFrom }]),
    ).toBe(true);
    expect(selectionRevealsLink(link, [{ from: link.to, to: link.to }])).toBe(
      false,
    );
  });

  it("reveals when a selection intersects the link", () => {
    expect(
      selectionRevealsLink(link, [{ from: link.to - 1, to: link.to + 2 }]),
    ).toBe(true);
    expect(
      selectionRevealsLink(link, [{ from: link.from - 2, to: link.from - 1 }]),
    ).toBe(false);
  });

  it("renders links whose syntax is not being edited", () => {
    expect(renderedLinks(links, [{ from: 0, to: 0 }])).toEqual([link]);
    expect(
      renderedLinks(links, [{ from: link.labelFrom, to: link.labelFrom }]),
    ).toEqual([]);
    const withImage = findMarkdownLinks(
      `![a](${MEDIA}) [b](https://e.com)`,
    );
    expect(renderedLinks(withImage, [{ from: 0, to: 0 }])).toHaveLength(1);
  });

  it("finds the link at a point and at its edges", () => {
    expect(linkAtPoint(links, link.labelFrom)?.label).toBe("man");
    expect(linkAtPoint(links, link.to)?.label).toBe("man");
    expect(linkAtPoint(links, link.from - 1)).toBeNull();
  });

  it("deletes the whole link from the adjacent Backspace/Delete", () => {
    expect(backspaceDeletion(links, link.to)).toEqual({
      from: link.from,
      to: link.to,
    });
    expect(backspaceDeletion(links, link.to + 1)).toBeNull();
    expect(deleteKeyDeletion(links, link.from)).toEqual({
      from: link.from,
      to: link.to,
    });
    expect(deleteKeyDeletion(links, link.from + 1)).toBeNull();
  });

  it("widens a selection inside the link to the whole link", () => {
    expect(
      expandSelectionDeletion(links, link.labelFrom, link.labelTo),
    ).toEqual({ from: link.from, to: link.to });
    expect(expandSelectionDeletion(links, link.from, link.to)).toEqual({
      from: link.from,
      to: link.to,
    });
    expect(
      expandSelectionDeletion(links, link.from - 1, link.labelTo),
    ).toBeNull();
    expect(expandSelectionDeletion(links, link.from, link.from)).toBeNull();
  });
});

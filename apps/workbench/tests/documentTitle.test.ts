import { describe, expect, it } from "vitest";

import { deriveTitleFromBody } from "../src/panels/documents/documentTitle";

describe("deriveTitleFromBody", () => {
  it("takes the first visible line and strips heading markers", () => {
    expect(deriveTitleFromBody("## Reading notes\n\nBody text")).toBe(
      "Reading notes",
    );
    expect(deriveTitleFromBody("   \r\n\r\n#  First line  \r\nSecond")).toBe(
      "First line",
    );
  });

  it("strips blockquote, list, task, and emphasis markers", () => {
    expect(deriveTitleFromBody("> **Important** point")).toBe(
      "Important point",
    );
    expect(deriveTitleFromBody("- [x] `code` and *em*")).toBe(
      "code and em",
    );
    expect(deriveTitleFromBody("1. ~~Old~~ new __title__")).toBe(
      "Old new title",
    );
  });

  it("keeps link text and image alt text", () => {
    expect(
      deriveTitleFromBody(
        "See [the article](https://example.test/a) now",
      ),
    ).toBe("See the article now");
    expect(deriveTitleFromBody("![Cover image](cover.png)\nReal title")).toBe(
      "Cover image",
    );
    expect(deriveTitleFromBody("![ ](cover.png)\n\nReal title")).toBe(
      "Real title",
    );
  });

  it("skips blank, fence, and thematic-break lines", () => {
    expect(deriveTitleFromBody("```\n# Inside\n```")).toBe("Inside");
    expect(deriveTitleFromBody("---\n***\n___\nTitle")).toBe("Title");
    expect(deriveTitleFromBody(">\n> Quoted title")).toBe("Quoted title");
  });

  it("collapses whitespace and truncates long lines on a word boundary", () => {
    expect(deriveTitleFromBody("  A   short\t title  ")).toBe("A short title");
    const word = "alpha";
    const long = Array.from({ length: 60 }, () => word).join(" ");
    const derived = deriveTitleFromBody(long);
    expect(Array.from(derived).length).toBeLessThanOrEqual(200);
    expect(derived.endsWith("…")).toBe(true);
    expect(derived.endsWith("alph…")).toBe(false);
    expect(long.startsWith(derived.slice(0, -1))).toBe(true);

    const noSpaces = "x".repeat(250);
    expect(deriveTitleFromBody(noSpaces)).toBe(`${"x".repeat(199)}…`);
  });

  it("returns an empty string when nothing is usable", () => {
    expect(deriveTitleFromBody("")).toBe("");
    expect(deriveTitleFromBody("   \n\n  ")).toBe("");
    expect(deriveTitleFromBody("#\n\n![](image.png)")).toBe("");
  });
});

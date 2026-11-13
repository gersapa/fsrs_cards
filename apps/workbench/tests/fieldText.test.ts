import { describe, expect, it } from "vitest";

import { fieldDisplayText } from "../src/noteTypes/fieldText";

const MEDIA = "063044a2-9217-427d-92bb-fb60cebe74002";

describe("field display text", () => {
  it("keeps plain text and empty values", () => {
    expect(fieldDisplayText("A 27-year-old man")).toBe("A 27-year-old man");
    expect(fieldDisplayText("")).toBe("");
  });

  it("shows a media link's label instead of the link", () => {
    expect(
      fieldDisplayText(
        `A 27-year-old man[media](media:${MEDIA}) comes to the office`,
      ),
    ).toBe("A 27-year-old man media comes to the office");
    expect(
      fieldDisplayText(`See [the scan](media:${MEDIA}) before answering.`),
    ).toBe("See the scan before answering.");
  });

  it("adds a word-boundary space only where words would touch", () => {
    expect(fieldDisplayText(`one[two](media:${MEDIA})three`)).toBe(
      "one two three",
    );
    expect(fieldDisplayText(`5[ref](media:${MEDIA})`)).toBe("5 ref");
    expect(fieldDisplayText(`one![](media:${MEDIA})two`)).toBe("one two");
    expect(fieldDisplayText("(see [map](https://x))")).toBe("(see map)");
    expect(fieldDisplayText("[x](https://x).")).toBe("x.");
    expect(fieldDisplayText(`a-[b](media:${MEDIA})`)).toBe("a-b");
  });

  it("shows a Markdown image's alt text, including media embeds", () => {
    expect(fieldDisplayText(`![chest x-ray](media:${MEDIA})`)).toBe(
      "chest x-ray",
    );
    expect(
      fieldDisplayText("![diagram](https://example.com/a.png) shows the path"),
    ).toBe("diagram shows the path");
    expect(fieldDisplayText(`![](media:${MEDIA})`)).toBe("");
  });

  it("unwraps external links and autolinks", () => {
    expect(
      fieldDisplayText("Read [NICE guidance](https://nice.org.uk/ng1)"),
    ).toBe("Read NICE guidance");
    expect(fieldDisplayText("Read <https://nice.org.uk/ng1>")).toBe(
      "Read https://nice.org.uk/ng1",
    );
  });

  it("unescapes brackets inside a link label but leaves stray escapes", () => {
    expect(fieldDisplayText(`[a \\[b\\] c](media:${MEDIA})`)).toBe("a [b] c");
    expect(fieldDisplayText("\\[not a link\\] stays")).toBe(
      "\\[not a link\\] stays",
    );
  });

  it("removes legacy HTML images and spaces block tags", () => {
    expect(
      fieldDisplayText(`<img src="media:${MEDIA}" alt="x"> after`),
    ).toBe("after");
    expect(fieldDisplayText("<p>one</p><p>two</p>")).toBe("one two");
    expect(fieldDisplayText("one<br>two")).toBe("one two");
    expect(fieldDisplayText("<td>one</td><td>two</td>")).toBe("one two");
    expect(fieldDisplayText("<li>one</li><li>two</li>")).toBe("one two");
    expect(fieldDisplayText("one<hr>two")).toBe("one two");
  });

  it("strips remaining inline tags and decodes entities", () => {
    expect(fieldDisplayText('<span class="c-red">red</span>')).toBe("red");
    expect(fieldDisplayText("<u>under</u>")).toBe("under");
    expect(fieldDisplayText("Pain &amp; fever&nbsp;&#39;today&#39;")).toBe(
      "Pain & fever 'today'",
    );
    expect(fieldDisplayText("&quot;quoted&quot;")).toBe('"quoted"');
    expect(fieldDisplayText("&lt;b&gt;x&lt;/b&gt;")).toBe("<b>x</b>");
  });

  it("collapses whitespace and newlines into one line", () => {
    expect(fieldDisplayText("  one\n\n two\t\tthree  ")).toBe("one two three");
    expect(fieldDisplayText("one\r\ntwo")).toBe("one two");
    expect(fieldDisplayText("&nbsp;&nbsp;one&nbsp;two&nbsp;")).toBe("one two");
  });

  it("preserves literal emphasis characters and comparisons", () => {
    expect(fieldDisplayText("snake_case and __init__")).toBe(
      "snake_case and __init__",
    );
    expect(fieldDisplayText("2 * 3 and **bold**")).toBe("2 * 3 and **bold**");
    expect(fieldDisplayText("2 < 3 and 5 > 4")).toBe("2 < 3 and 5 > 4");
  });

  it("leaves cloze markers and LaTeX as stored", () => {
    expect(fieldDisplayText("The {{c1::mitochondria}} is the powerhouse")).toBe(
      "The {{c1::mitochondria}} is the powerhouse",
    );
    expect(fieldDisplayText("$x^2$")).toBe("$x^2$");
  });

  it("is idempotent", () => {
    const once = fieldDisplayText(
      `[label](media:${MEDIA}) &amp; <b>bold</b>\n![img](media:${MEDIA})`,
    );
    expect(fieldDisplayText(once)).toBe(once);
  });
});

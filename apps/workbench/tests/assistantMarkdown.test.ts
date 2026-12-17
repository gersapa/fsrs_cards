import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AssistantMarkdown } from "../src/shell/AssistantMarkdown";

describe("AssistantMarkdown", () => {
  it("renders markdown formatting into HTML elements", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMarkdown, {
        content:
          "**Bold** and `code`\n\n- one\n- two\n\n| A | B |\n| - | - |\n| 1 | 2 |",
      }),
    );

    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<table>");
    expect(html).toContain("<td>1</td>");
  });

  it("renders https markdown images inline with a link to the full image", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMarkdown, {
        content: "![Bite cell](https://example.com/bite-cell.png)",
      }),
    );

    expect(html).toContain(
      '<a href="https://example.com/bite-cell.png" target="_blank" rel="noreferrer noopener">',
    );
    expect(html).toContain('<img src="https://example.com/bite-cell.png"');
    expect(html).toContain('alt="Bite cell"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('referrerPolicy="no-referrer"');
  });

  it("falls back to the alt text for non-https images", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMarkdown, {
        content: "![Local](http://example.com/a.png) ![Data](data:image/png;base64,AAAA)",
      }),
    );

    expect(html).not.toContain("<img");
    expect(html).toContain("[Local]");
    expect(html).toContain("[Data]");
  });

  it("does not inject raw HTML", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMarkdown, {
        content: '<script>alert("x")</script>',
      }),
    );

    expect(html).not.toContain("<script");
  });
});

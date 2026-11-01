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

  it("does not inject raw HTML", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMarkdown, {
        content: '<script>alert("x")</script>',
      }),
    );

    expect(html).not.toContain("<script");
  });
});

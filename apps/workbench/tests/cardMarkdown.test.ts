import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CardMarkdown } from "../src/noteTypes/CardMarkdown";

function render(
  content: string,
  inline = false,
  zoomableImages = false,
): string {
  return renderToStaticMarkup(
    createElement(CardMarkdown, { content, inline, zoomableImages }),
  );
}

describe("CardMarkdown", () => {
  it("renders GFM formatting into elements", () => {
    const html = render(
      "**Bold** and `code`\n\n- one\n- two\n\n| A | B |\n| - | - |\n| 1 | 2 |",
    );

    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("fsrs-md");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<table>");
    expect(html).toContain("<td>1</td>");
  });

  it("wraps a table in a horizontal scroll container", () => {
    const html = render("| A | B |\n| - | - |\n| 1 | 2 |");
    const wrapper = html.indexOf('data-testid="card-table-scroll"');

    expect(wrapper).toBeGreaterThan(-1);
    expect(html).toContain("fsrs-table-scroll");
    expect(html.indexOf("<table>", wrapper)).toBeGreaterThan(wrapper);
    expect(html).toContain("<td>1</td>");
  });

  it("marks inline Markdown wrappers", () => {
    const html = render("**Bold**", true);

    expect(html).toContain("fsrs-md");
    expect(html).toContain("fsrs-md--inline");
  });

  it("turns a single newline into a line break", () => {
    const html = render("line one\nline two");

    expect(html).toContain("<br");
    expect(html).toContain("line two");
  });

  it("allows the safe formatting subset", () => {
    const html = render(
      '<u>under</u> <mark>high</mark> <span class="c-red">red</span> ' +
        '<div class="align-center">\n\n**centered**\n\n</div>',
    );

    expect(html).toContain("<u>under</u>");
    expect(html).toContain("<mark>high</mark>");
    expect(html).toContain('<span class="c-red">red</span>');
    expect(html).toContain('class="align-center"');
    expect(html).toContain("<strong>centered</strong>");
  });

  it("strips scripts, event handlers, styles, and dangerous URLs", () => {
    const html = render(
      '<script>alert("x")</script>' +
        '<iframe src="https://evil.example"></iframe>' +
        '<img src="https://example.com/x.png" onerror="alert(1)" style="color:red">' +
        '<a href="javascript:alert(1)">bad</a>' +
        '<span class="unknown-class" style="position:fixed">x</span>',
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("style=");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("unknown-class");
  });

  it("renders alt text instead of an unsafe image", () => {
    const html = render("![diagram](http://example.com/diagram.png)");

    expect(html).not.toContain("<img");
    expect(html).toContain("[diagram]");
  });

  it("renders a safe https image with lazy loading", () => {
    const html = render("![diagram](https://example.com/diagram.png)");

    expect(html).toContain("<img");
    expect(html).toContain('src="https://example.com/diagram.png"');
    expect(html).toContain('alt="diagram"');
    expect(html).toContain('loading="lazy"');
  });

  it("renders an image-hosted link as the picture", () => {
    const html = render(
      "[Gaucher cells](https://images.openai.com/static-rsc-4/abc?purpose=inline)",
    );

    expect(html).toContain("<img");
    expect(html).toContain(
      'src="https://images.openai.com/static-rsc-4/abc?purpose=inline"',
    );
    expect(html).toContain('alt="Gaucher cells"');
    expect(html).not.toContain("<a ");
  });

  it("keeps ordinary links as links", () => {
    const html = render("[Case report](https://example.com/case)");

    expect(html).toContain("<a ");
    expect(html).not.toContain("<img");
  });

  it("renders a link to an image file extension as the picture", () => {
    const html = render("[Flask](https://example.com/flask.png)");

    expect(html).toContain("<img");
    expect(html).toContain('src="https://example.com/flask.png"');
  });

  it("marks a link-rendered picture for the Review zoom resolver", () => {
    const html = render("[Flask](https://example.com/flask.png)");

    expect(html).toContain(
      'data-link-image-src="https://example.com/flask.png"',
    );
    expect(html).not.toContain('data-zoomable="true"');
    expect(html).not.toContain('data-testid="media-zoom-badge"');
  });

  it("frames a link-rendered picture on the zoom-enabled back side", () => {
    const html = render(
      "[Flask](https://example.com/flask.png)",
      false,
      true,
    );

    expect(html).toContain('data-zoomable="true"');
    expect(html).toContain('data-testid="media-zoom-badge"');
    expect(html).toContain(
      'data-link-image-src="https://example.com/flask.png"',
    );
  });

  it("keeps inline link-rendered pictures frame-free", () => {
    const html = render(
      "[Flask](https://example.com/flask.png)",
      true,
      true,
    );

    expect(html).toContain(
      'data-link-image-src="https://example.com/flask.png"',
    );
    expect(html).not.toContain('data-zoomable="true"');
  });

  it("does not mark a raw remote Markdown image as a link picture", () => {
    const html = render("![Flask](https://example.com/flask.png)", false, true);

    expect(html).toContain("<img");
    expect(html).not.toContain("data-link-image-src");
    expect(html).not.toContain('data-zoomable="true"');
  });

  it("renders an angle-bracketed image destination from the paste bridge", () => {
    const html = render(
      "![Keratin pearls](<https://example.com/keratin.png?sig=a,b>)",
    );

    expect(html).toContain("<img");
    expect(html).toContain(
      'src="https://example.com/keratin.png?sig=a,b"',
    );
  });

  it("shows a fallback for a media reference without a media provider", () => {
    const html = render(
      "![diagram](media:018f0000-0000-7000-8000-000000000001)",
    );

    expect(html).not.toContain("<img");
    expect(html).toContain("[diagram]");
    expect(html).toContain("data-media-state");
  });

  it("renders a media link as a clickable card link", () => {
    const html = render(
      "[open the diagram](media:018f0000-0000-7000-8000-000000000001)",
    );

    expect(html).toContain(
      'href="media:018f0000-0000-7000-8000-000000000001"',
    );
    expect(html).toContain(">open the diagram</a>");
  });

  it("does not turn a malformed media link into an anchor", () => {
    const html = render("[bad](media:not-a-uuid)");

    expect(html).not.toContain("<a");
    expect(html).toContain("bad");
  });

  it("accepts a raw media link through the sanitizer", () => {
    const html = render(
      '<a href="media:018f0000-0000-7000-8000-000000000001">raw link</a>',
    );

    expect(html).toContain(
      'href="media:018f0000-0000-7000-8000-000000000001"',
    );
    expect(html).toContain("raw link");
  });

  it("accepts a raw media image through the sanitizer", () => {
    const html = render(
      '<img src="media:018f0000-0000-7000-8000-000000000001" alt="raw">',
    );

    expect(html).not.toContain("<img");
    expect(html).not.toContain("src=");
    expect(html).toContain("[raw]");
  });

  it("keeps inline mode free of block wrappers", () => {
    const html = render("- one\n- two", true);

    expect(html).not.toContain("<ul>");
    expect(html).not.toContain("<p>");
    expect(html).toContain("one");
    expect(html).toContain("two");
  });

  it("renders inline TeX delimiters with KaTeX", () => {
    const html = render(String.raw`NNT is \(1/ARR\) today.`);

    expect(html).toContain('class="katex"');
    expect(html).not.toContain(String.raw`\(`);
    expect(html).toContain("today.");
  });

  it("renders a display TeX block after a text line", () => {
    const html = render(
      String.raw`Formula
\[ \boxed{NNT=\frac{1}{ARR}} \]`,
    );

    expect(html).toContain("<p>Formula</p>");
    expect(html).toContain("katex-display");
    expect(html).toContain("menclose");
    expect(html).not.toContain(String.raw`\[`);
    expect(html).not.toContain(String.raw`\]`);
  });

  it("renders the pasted ChatGPT block as display math", () => {
    const html = render(String.raw`Formula
\[ \boxed{NNT=\frac{1}{ARR}} \]

ARR is calculated as:

\[ ARR=CER-EER \]

\[ NNT=\frac{1}{0.08}=12.5\rightarrow\boxed{13} \]`);

    expect(html.match(/katex-display/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain("NNT");
    expect(html).toContain("menclose");
    expect(html).not.toContain(String.raw`\[`);
  });

  it("renders dollar math but leaves single-dollar currency as text", () => {
    const inline = render(String.raw`inline $$x^2$$ and text`);
    const display = render("$$\nx^2\n$$");
    const currency = render("costs $5 vs $10 and $5-$10");

    expect(inline).toContain('class="katex"');
    expect(inline).not.toContain("katex-display");
    expect(display).toContain("katex-display");
    expect(currency).not.toContain("katex");
    expect(currency).toContain("$5");
    expect(currency).toContain("$10");
  });

  it("leaves math delimiters alone in code", () => {
    const html = render("`\\(x\\)`\n\n```\n\\[x\\]\n```");

    expect(html).not.toContain("katex");
    expect(html).toContain(String.raw`\(x\)`);
    expect(html).toContain(String.raw`\[x\]`);
  });

  it("leaves an unmatched doubled-backslash delimiter literal", () => {
    const html = render(String.raw`\\[x`);

    expect(html).not.toContain("katex");
    expect(html).toContain(String.raw`\[x`);
  });

  it("lifts a mid-line display delimiter onto its own lines", () => {
    const html = render(String.raw`value \[x\] follows`);

    expect(html).toContain("katex-display");
    expect(html).toContain("value");
    expect(html).toContain("follows");
    expect(html).not.toContain(String.raw`\[`);
  });

  it("renders a multiline display formula that starts mid-line", () => {
    const html = render(
      String.raw`Winter's formula\[
\boxed{PaCO_2=1.5\times[HCO_3^-]+8\pm2}
\]`,
    );

    expect(html).toContain("katex-display");
    expect(html).toContain("menclose");
    expect(html).toContain("Winter&#x27;s formula");
    expect(html).not.toContain(String.raw`\[`);
  });

  it("does not lift display delimiters inside code", () => {
    const html = render("`value \\[x\\] follows`");

    expect(html).not.toContain("katex");
    expect(html).toContain(String.raw`\[x\]`);
  });

  it("renders malformed TeX as an in-place error without throwing", () => {
    const html = render(String.raw`Bad \(\frac{1}{\) math`);

    expect(html).toContain("katex-error");
    expect(html).toContain("math");
  });

  it("collapses ChatGPT's doubled-backslash display delimiter", () => {
    const html = render(
      String.raw`\\[ \boxed{\text{Power}=1-\beta} \\]`,
    );

    expect(html).toContain("katex-display");
    expect(html).toContain("menclose");
    expect(html).not.toContain("\\\\[");
  });

  it("collapses ChatGPT's doubled-backslash inline delimiter", () => {
    const html = render(String.raw`power is \\(1-\beta\\) here`);

    expect(html).toContain('class="katex"');
    expect(html).toContain("here");
  });

  it("does not collapse doubled delimiters inside code", () => {
    const html = render("```\n\\\\[ x \\\\]\n```");

    expect(html).not.toContain("katex");
  });

  it("keeps KaTeX's SVG radical in inline mode", () => {
    const html = render(String.raw`\(\sqrt{x}\)`, true);

    expect(html).toContain('class="katex"');
    expect(html).toContain("<svg");
    expect(html).toContain("<path");
    expect(html).not.toContain("<p>");
    expect(html).not.toContain("<pre>");
  });

  it("still strips raw SVG and MathML before KaTeX", () => {
    const html = render(
      String.raw`<math><mi>x</mi></math><svg><path d="M0 0"/></svg>`,
      true,
    );

    expect(html).not.toContain("<math");
    expect(html).not.toContain("<svg");
  });

  it("hands a mermaid fence to the diagram renderer with a code fallback", () => {
    const html = render("```mermaid\nflowchart TD\n  A --> B\n```");

    expect(html).toContain("data-mermaid-diagram");
    expect(html).toContain('data-mermaid-state="pending"');
    expect(html).toContain('class="language-mermaid"');
    expect(html).toContain("flowchart TD");
  });

  it("leaves other fenced code blocks as plain code", () => {
    const html = render("```js\nconst x = 1;\n```");

    expect(html).not.toContain("data-mermaid-diagram");
    expect(html).toContain('class="language-js"');
    expect(html).toContain("<pre>");
  });

  it("does not create a diagram block in inline mode", () => {
    const html = render("```mermaid\nflowchart TD\n  A --> B\n```", true);

    expect(html).not.toContain("data-mermaid-diagram");
    expect(html).toContain("flowchart TD");
  });
});

import { describe, expect, it } from "vitest";

import {
  isRemoteImageUrl,
  pastedHtmlToMarkdown,
} from "../src/media/pastedHtml";

describe("isRemoteImageUrl", () => {
  it("accepts absolute https URLs", () => {
    expect(isRemoteImageUrl("https://example.com/a.png")).toBe(true);
  });

  it("rejects other schemes, relative paths, and media references", () => {
    expect(isRemoteImageUrl("http://example.com/a.png")).toBe(false);
    expect(isRemoteImageUrl("data:image/png;base64,aGVsbG8=")).toBe(false);
    expect(isRemoteImageUrl("/images/a.png")).toBe(false);
    expect(isRemoteImageUrl("media:00000000-0000-0000-0000-000000000000")).toBe(
      false,
    );
  });
});

describe("pastedHtmlToMarkdown", () => {
  it("keeps a remote image in place between the copied paragraphs", () => {
    const markdown = pastedHtmlToMarkdown(
      "<div><p>Endogenous PTH is suppressed.</p>" +
        '<figure><img src="https://example.com/keratin.png" ' +
        'alt="Keratin pearls"></figure>' +
        "<p>Intercellular bridges</p></div>",
    );

    expect(markdown).not.toBeNull();
    const text = markdown ?? "";
    expect(text).toContain("Endogenous PTH is suppressed.");
    expect(text).toContain(
      "![Keratin pearls](<https://example.com/keratin.png>)",
    );
    expect(text.indexOf("Endogenous PTH")).toBeLessThan(
      text.indexOf("![Keratin pearls]"),
    );
    expect(text.indexOf("![Keratin pearls]")).toBeLessThan(
      text.indexOf("Intercellular bridges"),
    );
  });

  it("decodes entities in src and alt text", () => {
    const markdown = pastedHtmlToMarkdown(
      '<img src="https://example.com/a.png?x=1&amp;y=2" ' +
        'alt="A &amp; B">',
    );

    expect(markdown).toBe("![A & B](<https://example.com/a.png?x=1&y=2>)");
  });

  it("escapes Markdown characters in the alt text", () => {
    expect(
      pastedHtmlToMarkdown(
        '<img src="https://example.com/a.png" alt="A [B] C">',
      ),
    ).toContain("![A \\[B\\] C]");
  });

  it("drops non-https, data, and icon-sized images", () => {
    const result = pastedHtmlToMarkdown(
      '<img src="http://example.com/a.png">' +
        '<img src="data:image/png;base64,aGVsbG8=">' +
        '<img src="/relative.png">' +
        '<img src="https://example.com/icon.png" width="16" height="16">' +
        "<p>plain text</p>",
    );

    expect(result).toBeNull();
  });

  it("bridges fragments that carry only the remote image", () => {
    expect(
      pastedHtmlToMarkdown(
        '<img src="https://example.com/answer.png" alt="answer">',
      ),
    ).toBe("![answer](<https://example.com/answer.png>)");
  });

  it("returns null when the fragment has no remote image", () => {
    expect(pastedHtmlToMarkdown("<p>just text</p>")).toBeNull();
  });

  it("never copies script or style content", () => {
    const markdown = pastedHtmlToMarkdown(
      "<style>.x{color:red}</style><script>alert(1)</script>" +
        "<p>Visible</p>" +
        '<img src="https://example.com/a.png">',
    );

    expect(markdown).toContain("Visible");
    expect(markdown).not.toContain("alert");
    expect(markdown).not.toContain("color:red");
  });

  it("keeps safe links as Markdown image-link candidates", () => {
    const markdown = pastedHtmlToMarkdown(
      '<p><a href="https://images.openai.com/a?purpose=inline">Gaucher cells</a>' +
        '</p><img src="https://example.com/lab.png">',
    );

    expect(markdown).toContain(
      "[Gaucher cells](<https://images.openai.com/a?purpose=inline>)",
    );
  });

  it("drops unsafe anchor targets and keeps their text", () => {
    const markdown = pastedHtmlToMarkdown(
      '<p><a href="javascript:alert(1)">Tap</a></p>' +
        '<img src="https://example.com/lab.png">',
    );

    expect(markdown).toContain("Tap");
    expect(markdown).not.toContain("javascript:");
  });

  it("uses lazy-loading attribute fallbacks", () => {
    expect(
      pastedHtmlToMarkdown('<img data-src="https://example.com/a.png">'),
    ).toContain("](<https://example.com/a.png>)");
  });

  it("resolves a protocol-relative source to https", () => {
    expect(
      pastedHtmlToMarkdown('<img src="//cdn.example.com/a.png">'),
    ).toBe("![](<https://cdn.example.com/a.png>)");
  });

  it("falls back to the first srcset candidate", () => {
    expect(
      pastedHtmlToMarkdown(
        '<img srcset="https://example.com/a.png 1x, ' +
          'https://example.com/a@2x.png 2x">',
      ),
    ).toContain("](<https://example.com/a.png>)");
  });

  it("keeps basic rich-text structure as Markdown", () => {
    const markdown = pastedHtmlToMarkdown(
      "<h2>Findings</h2>" +
        "<p><strong>Bold</strong> and <em>italic</em> and <del>removed</del></p>" +
        "<ul><li>One</li><li>Two</li></ul>" +
        '<p>Read <a href="https://example.com/a">the source</a>.</p>',
    );
    expect(markdown).not.toBeNull();
    const text = markdown ?? "";
    expect(text).toContain("## Findings");
    expect(text).toContain("**Bold** and *italic* and ~~removed~~");
    expect(text).toContain("- One");
    expect(text).toContain("- Two");
    expect(text).toContain("[the source](<https://example.com/a>)");
  });

  it("converts nested emphasis without dropping the outer tag", () => {
    expect(
      pastedHtmlToMarkdown("<p><strong>bold <em>both</em></strong></p>"),
    ).toBe("**bold *both***");
  });

  it("turns pre/code into a fenced block with its language", () => {
    const markdown = pastedHtmlToMarkdown(
      '<pre><code class="language-python">print(&quot;hi&quot;)\nnext</code></pre>',
    );
    expect(markdown).toBe('```python\nprint("hi")\nnext\n```');
  });

  it("converts inline code and keeps backticks balanced", () => {
    expect(pastedHtmlToMarkdown("<p>Use <code>a`b</code> now</p>")).toBe(
      "Use ``a`b`` now",
    );
  });

  it("extracts LaTeX from a KaTeX container and drops rendered glyphs", () => {
    const markdown = pastedHtmlToMarkdown(
      '<p>Energy <span class="katex"><span class="katex-mathml"><math><semantics>' +
        '<annotation encoding="application/x-tex">E = mc^2</annotation>' +
        '</semantics></math></span><span class="katex-html" aria-hidden="true">E=mc2</span>' +
        "</span> stays.</p>",
    );
    expect(markdown).toBe("Energy \\(E = mc^2\\) stays.");
  });

  it("uses display delimiters for MathJax block math", () => {
    const markdown = pastedHtmlToMarkdown(
      '<mjx-container display="true"><mjx-math><semantics>' +
        '<annotation encoding="application/x-tex">\\begin{aligned}a&amp;=b\\end{aligned}</annotation>' +
        "</semantics></mjx-math></mjx-container>",
    );
    expect(markdown).toBe("\\[\\begin{aligned}a&=b\\end{aligned}\\]");
  });

  it("converts a simple table to a GFM table", () => {
    expect(
      pastedHtmlToMarkdown(
        "<table><thead><tr><th>Name</th><th>Value</th></tr></thead>" +
          "<tbody><tr><td><strong>A</strong></td><td>1</td></tr></tbody></table>",
      ),
    ).toBe("| Name | Value |\n| --- | --- |\n| **A** | 1 |");
  });

  it("keeps the inline tags Markdown cannot express", () => {
    expect(
      pastedHtmlToMarkdown(
        "<p>H<sub>2</sub>O, <sup>14</sup>C, <u>under</u>, <mark>mark</mark></p>",
      ),
    ).toBe("H<sub>2</sub>O, <sup>14</sup>C, <u>under</u>, <mark>mark</mark>");
  });

  it("extracts TeX from plain MathML", () => {
    expect(
      pastedHtmlToMarkdown(
        '<math><semantics><annotation encoding="application/x-tex">\\alpha</annotation>' +
          "</semantics></math>",
      ),
    ).toBe("\\(\\alpha\\)");
  });

  it("returns null for an unformatted fragment or an unsafe-only link", () => {
    expect(pastedHtmlToMarkdown("<p>just text</p>")).toBeNull();
    expect(
      pastedHtmlToMarkdown('<p><a href="javascript:alert(1)">Tap</a></p>'),
    ).toBeNull();
  });
});

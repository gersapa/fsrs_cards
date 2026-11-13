/**
 * One-line, learner-facing text for a stored note field.
 *
 * Browse table cells and Quick Search lines show the text Review shows, not
 * the stored source: a Markdown link keeps its label, an embedded image keeps
 * its alt text, HTML tags and entities disappear, and whitespace collapses to
 * one line. A link that touches letters or digits gains a space at the word
 * boundary, so `man[media](media:…)` reads "man media" rather than
 * "manmedia". The raw value stays in the editor, and sorting/search/ranking
 * always use the stored value.
 *
 * This is deliberately more conservative than `plainCardText` (typed-answer
 * comparison, which also strips single-marker emphasis and list markers):
 * literal `snake_case`, `2 * 3`, and `x < 5` must survive. Cloze markers and
 * LaTeX are left as stored; nested unescaped brackets and parentheses inside a
 * link target are outside this simple projection.
 */

/** `![alt](target)` and `[label](target)`, with `\` escapes in the label. */
const MARKDOWN_LINK = /(!?)\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g;

/** Legacy HTML media/remote images carry no displayable text. */
const HTML_IMAGE = /<img\b[^>]*>/gi;

/**
 * Block-level tags become a space so `<p>one</p><p>two</p>` is not "onetwo".
 * Inline tags are removed without spacing.
 */
const BLOCK_TAG =
  /<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b[^>]*>/gi;

/** Schemes that may appear as a bare `<https://…>` autolink. */
const AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]*:[^<>\s]+)>/g;

/** A tag must start with a letter so prose like `2 < 3 and 5 > 4` survives. */
const HTML_TAG = /<\/?[A-Za-z][^<>]*>/g;

/** Unicode letters, digits, and underscore: word characters for spacing. */
const WORD_CHAR = /[\p{L}\p{N}_]/u;

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
};

const HTML_ENTITY = /&(nbsp|amp|lt|gt|quot|#39|apos);/g;

function unescapeLabel(label: string): string {
  return label.replace(/\\([\\[\]])/g, "$1");
}

export function fieldDisplayText(value: string): string {
  if (!value) {
    return "";
  }
  return value
    .replace(/\r\n?/g, "\n")
    .replace(HTML_IMAGE, "")
    .replace(BLOCK_TAG, " ")
    .replace(AUTOLINK, "$1")
    .replace(
      MARKDOWN_LINK,
      (match, _bang: string, label: string, offset: number, source: string) => {
        const text = unescapeLabel(label);
        if (text === "") {
          // A removed embed between words must not glue them together.
          return " ";
        }
        // "man[media](…)" reads as "man media", not "manmedia".
        const before = source.charAt(offset - 1);
        const after = source.charAt(offset + match.length);
        const spaceBefore =
          WORD_CHAR.test(before) && WORD_CHAR.test(text.charAt(0));
        const spaceAfter =
          WORD_CHAR.test(text.charAt(text.length - 1)) &&
          WORD_CHAR.test(after);
        return `${spaceBefore ? " " : ""}${text}${spaceAfter ? " " : ""}`;
      },
    )
    .replace(HTML_TAG, "")
    .replace(HTML_ENTITY, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/\s+/g, " ")
    .trim();
}

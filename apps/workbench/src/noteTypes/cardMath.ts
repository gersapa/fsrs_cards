import type { Options as KatexOptions } from "rehype-katex";

import { CARD_INLINE_ELEMENTS } from "./cardMarkdownPolicy";

/**
 * KaTeX options for card text.
 *
 * `rehype-katex` owns `throwOnError`: it renders a KaTeX error in place instead
 * of letting a bad formula escape the card. `trust: false` keeps `\href`,
 * `\url`, `\htmlClass`, `\htmlStyle` and `\includegraphics` inert, and the
 * expansion/size caps bound untrusted input.
 */
export const KATEX_OPTIONS: Readonly<KatexOptions> = {
  strict: "ignore",
  trust: false,
  maxSize: 20,
  maxExpand: 1000,
  output: "htmlAndMathml",
  errorColor: "var(--danger)",
};

/**
 * Elements KaTeX emits for its generated output (MathML for accessibility,
 * HTML wrappers for layout, SVG for stretchy delimiters and radicals).
 *
 * These names are only added to the compact inline allowlist. The sanitizer
 * schema is unchanged and runs first: raw `<math>` or `<svg>` in a field is
 * stripped before KaTeX ever sees the tree, so this list cannot re-admit
 * imported markup.
 */
export const CARD_MATH_ELEMENTS = [
  // MathML accessibility tree.
  "math",
  "semantics",
  "annotation",
  "mrow",
  "mi",
  "mn",
  "mo",
  "ms",
  "mtext",
  "mspace",
  "mfrac",
  "msqrt",
  "mroot",
  "msup",
  "msub",
  "msubsup",
  "munder",
  "mover",
  "munderover",
  "mtable",
  "mtr",
  "mtd",
  "mstyle",
  "mpadded",
  "mphantom",
  "menclose",
  "merror",
  "mmultiscripts",
  "mprescripts",
  "none",
  "maction",
  // KaTeX's SVG spans for radicals and stretchy delimiters.
  "svg",
  "path",
  "line",
  "g",
  "use",
  "defs",
  "rect",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "symbol",
  "marker",
  "clipPath",
] as const;

/** The inline allowlist plus the KaTeX-generated elements. */
export const CARD_INLINE_ELEMENTS_WITH_MATH: readonly string[] = [
  ...CARD_INLINE_ELEMENTS,
  ...CARD_MATH_ELEMENTS,
];

const PROTECTED = "\u0000FSRS_MATH_PROTECTED_";

function protect(
  source: string,
  pattern: RegExp,
  saved: string[],
): string {
  return source.replace(pattern, (match) => {
    const index = saved.push(match) - 1;
    return `${PROTECTED}${index}\u0000`;
  });
}

/** Remove one backslash from each side of a matched doubled pair. */
function collapsePairs(source: string, open: string, close: string): string {
  let text = "";
  let index = 0;
  while (index < source.length) {
    const start = source.indexOf(open, index);
    if (start === -1) {
      text += source.slice(index);
      break;
    }
    const end = source.indexOf(close, start + open.length);
    if (end === -1) {
      text += source.slice(index);
      break;
    }
    const body = source.slice(start + open.length, end);
    if (body.includes("\u0000") || /\n[ \t]*\n/.test(body)) {
      text += source.slice(index, start + open.length);
      index = start + open.length;
      continue;
    }
    text += source.slice(index, start);
    text += open.slice(1) + body + close.slice(1);
    index = end + close.length;
  }
  return text;
}

function restore(text: string, saved: string[]): string {
  for (let index = 0; index < saved.length; index += 1) {
    text = text.replace(
      `${PROTECTED}${index}\u0000`,
      () => saved[index] ?? "",
    );
  }
  return text;
}

function protectBlocks(source: string, saved: string[]): string {
  let text = protect(
    source,
    /^ {0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}(?:`{3,}|~{3,})[ \t]*$/gm,
    saved,
  );
  text = protect(text, /(`+)([\s\S]*?)\1/g, saved);
  return text;
}

/**
 * ChatGPT sometimes copies math with a doubled backslash
 * (`\\[ ... \\]`, `\\( ... \\)`). CommonMark reads the first pair as an
 * escaped backslash, so the math parser never sees the delimiter.
 *
 * Collapse only a matched double-backslash pair, and never touch code spans,
 * fenced code, existing math, or a pair that crosses a blank line. Single
 * backslashes and all TeX commands inside the formula are left verbatim.
 */
export function collapseDoubleBackslashMath(source: string): string {
  const saved: string[] = [];
  let text = protectBlocks(source, saved);
  text = protect(text, /(?<!\\)\\\[[\s\S]*?(?<!\\)\\\]/g, saved);
  text = protect(text, /(?<!\\)\\\([\s\S]*?(?<!\\)\\\)/g, saved);
  text = protect(text, /\$\$[\s\S]*?\$\$/g, saved);

  text = collapsePairs(text, "\\\\[", "\\\\]");
  text = collapsePairs(text, "\\\\(", "\\\\)");

  return restore(text, saved);
}

/**
 * `remark-math-extended` only treats `\[...\]` as display math when the
 * delimiter starts a line and `\]` ends one. Content such as
 * `Winter's formula\[ ... \]` puts the opener mid-sentence, where CommonMark
 * consumes both delimiters as escapes and the formula shows as raw text.
 *
 * Lift matched display math onto its own lines. Code spans, fenced code,
 * existing inline math and dollar math stay untouched.
 */
function liftDisplayMath(source: string): string {
  const saved: string[] = [];
  let text = protectBlocks(source, saved);
  text = protect(text, /(?<!\\)\\\([\s\S]*?(?<!\\)\\\)/g, saved);
  text = protect(text, /\$\$[\s\S]*?\$\$/g, saved);

  const pattern =
    /(?<!\\)\\\[(?:(?!\r?\n[ \t]*\r?\n)[\s\S])*?(?<!\\)\\\]/g;
  let result = "";
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    result += text.slice(last, start);
    if (result.length > 0 && !/[\r\n]$/.test(result)) {
      result += "\n";
    }
    result += match[0];
    if (
      end < text.length &&
      !/^[ \t]*(?:\r?\n)/.test(text.slice(end))
    ) {
      result += "\n";
    }
    last = end;
  }
  result += text.slice(last);

  return restore(result, saved);
}

/**
 * Pre-parse normalization for card math: collapse ChatGPT's doubled
 * delimiters and lift mid-line display math onto its own lines.
 */
export function normalizeCardMath(source: string): string {
  return liftDisplayMath(collapseDoubleBackslashMath(source));
}

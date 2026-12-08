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

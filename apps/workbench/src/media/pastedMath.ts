/**
 * Normalize Obsidian-style inline math on paste.
 *
 * Obsidian copies inline math as `$...$`, while the card renderer accepts
 * `\(...\)`, `\[...\]`, and `$$...$$`. Rewrite only content that clearly looks
 * like math so currency such as `$5 and $10` is left alone. Code spans and
 * fences are protected first.
 */

const FENCED_CODE =
  /^ {0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}(?:`{3,}|~{3,})[ \t]*$/gm;
const INLINE_CODE = /(`+)([\s\S]*?)\1/g;
const DISPLAY_MATH = /\$\$[\s\S]*?\$\$/g;
const INLINE_MATH = /(?<!\\)\$([^$\n]+?)\$/g;
const PROTECTED = "\u0000FSRS_DOLLAR_MATH_";

function protect(source: string, pattern: RegExp, saved: string[]): string {
  return source.replace(pattern, (match) => {
    const index = saved.push(match) - 1;
    return `${PROTECTED}${index}\u0000`;
  });
}

/**
 * A conservative math test. A strong TeX signal (`\`, `^`, `_`, braces, Greek)
 * always counts; otherwise the content must look like a short variable or a
 * formula, never a currency amount.
 */
function looksLikeMath(content: string): boolean {
  const value = content.trim();
  if (value === "") {
    return false;
  }
  if (/[\\^_{}]/.test(value)) {
    return true;
  }
  if (/[Ͱ-Ͽ]/.test(value)) {
    return true;
  }
  if (/^[A-Za-z]$/.test(value)) {
    return true;
  }
  if (/\s/.test(value)) {
    return /[A-Za-z]/.test(value) && value.includes("=");
  }
  return /[A-Za-z]/.test(value) && /[+*/=<>()]/.test(value);
}

export function normalizePastedDollarMath(value: string): string {
  if (!value.includes("$")) {
    return value;
  }
  const saved: string[] = [];
  let text = value;
  text = protect(text, FENCED_CODE, saved);
  text = protect(text, INLINE_CODE, saved);
  text = protect(text, DISPLAY_MATH, saved);
  text = text.replace(INLINE_MATH, (match, content: string) => {
    return looksLikeMath(content) ? `\\(${content}\\)` : match;
  });
  for (let index = 0; index < saved.length; index += 1) {
    text = text.replace(`${PROTECTED}${index}\u0000`, () => saved[index] ?? "");
  }
  return text;
}

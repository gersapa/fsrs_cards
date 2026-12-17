/**
 * Prefixes every selector in a card type's CSS with a scope class, so template
 * styling cannot leak into the workbench or another card type. Media queries
 * are scoped too; other at-rules are dropped.
 */
export function scopedCss(css: string, scope: string): string {
  const source = css.trim();
  if (!source) {
    return "";
  }
  const style = document.createElement("style");
  style.textContent = source;
  document.head.appendChild(style);
  try {
    const sheet = style.sheet;
    if (!sheet) {
      return "";
    }
    const rules: string[] = [];
    const scopeSelector = (selectorText: string): string =>
      splitSelectorList(selectorText)
        .map((selector) => `${scope} ${selector}`)
        .join(", ");
    for (const rule of Array.from(sheet.cssRules)) {
      if (rule instanceof CSSStyleRule) {
        rules.push(`${scopeSelector(rule.selectorText)} { ${rule.style.cssText} }`);
      } else if (rule instanceof CSSMediaRule) {
        const inner: string[] = [];
        for (const child of Array.from(rule.cssRules)) {
          if (child instanceof CSSStyleRule) {
            inner.push(
              `${scopeSelector(child.selectorText)} { ${child.style.cssText} }`,
            );
          }
        }
        if (inner.length > 0) {
          rules.push(`@media ${rule.conditionText} { ${inner.join(" ")} }`);
        }
      }
    }
    return rules.join("\n");
  } finally {
    style.remove();
  }
}

/** Split a selector list on top-level commas, leaving :is(a, b) intact. */
function splitSelectorList(selectorText: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let index = 0; index < selectorText.length; index += 1) {
    const char = selectorText[index];
    if (quote) {
      if (char === "\\") {
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(" || char === "[") {
      depth += 1;
    } else if (char === ")" || char === "]") {
      depth = Math.max(0, depth - 1);
    } else if (char === "," && depth === 0) {
      parts.push(selectorText.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(selectorText.slice(start).trim());
  return parts.filter((part) => part.length > 0);
}

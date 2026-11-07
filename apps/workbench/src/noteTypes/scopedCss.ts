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
    for (const rule of Array.from(sheet.cssRules)) {
      if (rule instanceof CSSStyleRule) {
        rules.push(`${scope} ${rule.selectorText} { ${rule.style.cssText} }`);
      } else if (rule instanceof CSSMediaRule) {
        const inner: string[] = [];
        for (const child of Array.from(rule.cssRules)) {
          if (child instanceof CSSStyleRule) {
            inner.push(`${scope} ${child.selectorText} { ${child.style.cssText} }`);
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

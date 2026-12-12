/**
 * Turn clipboard `text/html` from a rendered answer into field Markdown.
 *
 * Browsers put rich HTML on the clipboard when text is copied from a rendered
 * answer, an Obsidian note, or a web page. Card fields are Markdown plus a
 * sanitized HTML subset, so this bridge keeps the basic structure — headings,
 * emphasis, lists, links, code, tables, inline HTML, and LaTeX — instead of
 * falling back to the plain-text rendering.
 *
 * DOM-free so it can run in the Node test environment.
 */

const IMG_TAG = /<img\b[^>]*>/gi;
const ANCHOR_TAG = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
const CODE_TAG = /<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi;
const COMMENT_BLOCK = /<!--[\s\S]*?-->/g;
const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi;
const HEAD_BLOCK = /<head\b[^>]*>[\s\S]*?<\/head\s*>/gi;
const BR_TAG = /<br\b[^>]*>/gi;
const HR_TAG = /<hr\b[^>]*\/?>/gi;
const CELL_CLOSE = /<\/(?:td|th)\s*>/gi;
const BLOCK_CLOSE =
  /<\/(?:p|div|li|tr|h[1-6]|figure|figcaption|blockquote|pre|ul|ol|table|thead|tbody|section|article|header|footer|dd|dt)\s*>/gi;
const ANY_TAG = /<\/?[a-zA-Z][^>]*>/g;
const ATTRIBUTE = /([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const LENGTH = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:px)?\s*$/;
const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]+));/gi;
const IMAGE_TOKEN = /\u0000IMG(\d+)\u0000/g;
const LINK_TOKEN = /\u0000LINK(\d+)\u0000/g;
const PART_TOKEN = /\u0000PART(\d+)\u0000/g;
const TOKEN_PREFIX = "\u0000PART";

/** Copied rich text often brings avatars and UI icons next to real pictures. */
const MIN_IMAGE_EDGE = 32;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

const INLINE_TAGS = ["u", "mark", "sub", "sup"];

interface ConversionState {
  formatted: boolean;
}

function decodeHtmlEntities(value: string): string {
  return value.replace(ENTITY, (match, decimal, hex, name) => {
    if (decimal !== undefined) {
      const code = Number(decimal);
      return Number.isFinite(code) ? safeCodePoint(code, match) : match;
    }
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? safeCodePoint(code, match) : match;
    }
    return NAMED_ENTITIES[String(name).toLowerCase()] ?? match;
  });
}

function safeCodePoint(code: number, fallback: string): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  ATTRIBUTE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTRIBUTE.exec(tag)) !== null) {
    const name = match[1];
    if (name === undefined) {
      continue;
    }
    attributes.set(name.toLowerCase(), match[2] ?? match[3] ?? "");
  }
  return attributes;
}

function parseLength(value: string | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const match = LENGTH.exec(value);
  if (match === null) {
    return null;
  }
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
}

/** Remote card images must be absolute `https:` URLs. */
export function isRemoteImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "";
  } catch {
    return false;
  }
}

/** First candidate in a `srcset` list; later entries repeat the same picture. */
function firstSrcsetUrl(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const first = value.split(",")[0]?.trim() ?? "";
  const url = first.split(/\s+/)[0] ?? "";
  return url === "" ? null : url;
}

const LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function safeLinkHref(value: string): string | null {
  try {
    return LINK_PROTOCOLS.has(new URL(value).protocol) ? value : null;
  } catch {
    return null;
  }
}

function markdownImage(alt: string, src: string): string {
  const label = alt
    .replace(/\s+/g, " ")
    .replace(/[\\[\]]/g, "\\$&")
    .trim();
  // Angle brackets keep signed query strings, parentheses and commas intact.
  return `![${label}](<${src.replace(/[<>]/g, "")}>)`;
}

/** Markdown for one `<img>` in the fragment, or null when it is not remote. */
function imageMarkdown(tag: string): string | null {
  const attributes = parseAttributes(tag);
  const raw =
    attributes.get("src") ??
    attributes.get("data-src") ??
    attributes.get("data-lazy-src") ??
    firstSrcsetUrl(attributes.get("srcset"));
  if (raw === null || raw === undefined) {
    return null;
  }
  let src = decodeHtmlEntities(raw).trim();
  if (src.startsWith("//")) {
    src = `https:${src}`;
  }
  if (!isRemoteImageUrl(src)) {
    return null;
  }
  const width = parseLength(attributes.get("width"));
  const height = parseLength(attributes.get("height"));
  if (
    width !== null &&
    height !== null &&
    width < MIN_IMAGE_EDGE &&
    height < MIN_IMAGE_EDGE
  ) {
    return null;
  }
  const alt = decodeHtmlEntities(attributes.get("alt") ?? "");
  return markdownImage(alt, src);
}

/** Strip every remaining tag; part tokens survive because they hold no `<`. */
function stripTags(value: string): string {
  return value.replace(ANY_TAG, "");
}

function partToken(parts: string[], value: string): string {
  const index = parts.push(value) - 1;
  return `${TOKEN_PREFIX}${index}\u0000`;
}

function restoreParts(value: string, parts: readonly string[]): string {
  return value.replace(PART_TOKEN, (_match, index: string) => {
    return parts[Number(index)] ?? "";
  });
}

/**
 * Index just past the matching closing tag for the opening tag at `start`.
 * Self-closing openings end at their own `>`. Returns -1 when unbalanced.
 */
function balancedElementEnd(
  html: string,
  tagName: string,
  start: number,
): number {
  const pattern = new RegExp(`<(/?)${tagName}\\b([^>]*)>`, "gi");
  pattern.lastIndex = start;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const closing = match[1] === "/";
    const selfClosing = !closing && /\/\s*$/.test(match[2] ?? "");
    if (closing) {
      depth -= 1;
    } else if (!selfClosing) {
      depth += 1;
    }
    if (depth <= 0) {
      return match.index + match[0].length;
    }
  }
  return -1;
}

/**
 * Replace balanced elements of one tag from the inside out. Processing the
 * last opening first keeps earlier offsets valid as replacements change the
 * string length.
 */
function replaceBlocks(
  html: string,
  tagName: string,
  convert: (block: string) => string | null,
  state: ConversionState,
): string {
  const openPattern = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  const starts: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = openPattern.exec(html)) !== null) {
    starts.push(match.index);
  }
  let result = html;
  for (let index = starts.length - 1; index >= 0; index -= 1) {
    const start = starts[index];
    if (start === undefined) {
      continue;
    }
    const end = balancedElementEnd(result, tagName, start);
    if (end < 0) {
      continue;
    }
    const replacement = convert(result.slice(start, end));
    if (replacement === null) {
      continue;
    }
    result = `${result.slice(0, start)}${replacement}${result.slice(end)}`;
    state.formatted = true;
  }
  return result;
}

function longestRun(value: string, character: string): number {
  let longest = 0;
  let current = 0;
  for (const item of value) {
    if (item === character) {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 0;
    }
  }
  return longest;
}

function codeSpanMarkdown(inner: string): string {
  const code = decodeHtmlEntities(stripTags(inner))
    .replace(/\r\n?/g, "\n")
    .trim();
  if (code === "") {
    return "";
  }
  const ticks = "`".repeat(longestRun(code, "`") + 1);
  return `${ticks}${code}${ticks}`;
}

function fencedCodeMarkdown(block: string): string {
  const pre = /<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/i.exec(block);
  if (pre === null) {
    return "";
  }
  const inner = pre[1] ?? "";
  const code = /<code\b([^>]*)>([\s\S]*?)<\/code\s*>/i.exec(inner);
  const codeHtml = code?.[2] ?? inner;
  const codeAttributes = code?.[1] ?? "";
  const classMatch = /class\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(
    codeAttributes,
  );
  const classNames = classMatch?.[1] ?? classMatch?.[2] ?? "";
  const language = /(?:^|\s)language-([^\s]+)/i.exec(classNames)?.[1] ?? "";
  let text = decodeHtmlEntities(stripTags(codeHtml)).replace(/\r\n?/g, "\n");
  text = text.replace(/^\n/, "").replace(/\n$/, "");
  if (text === "" && language === "") {
    return "";
  }
  const fence = "`".repeat(Math.max(3, longestRun(text, "`") + 1));
  return `\n\n${fence}${language}\n${text}\n${fence}\n\n`;
}

function annotationTex(block: string): { tex: string; display: boolean } | null {
  const annotation =
    /<annotation\b[^>]*\bencoding\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/annotation\s*>/i.exec(
      block,
    );
  if (annotation === null) {
    return null;
  }
  const encoding = annotation[1] ?? annotation[2] ?? "";
  if (!/tex/i.test(encoding)) {
    return null;
  }
  const tex = decodeHtmlEntities(annotation[3] ?? "").trim();
  if (tex === "") {
    return null;
  }
  const display =
    /katex-display|display\s*=\s*(?:"(?:block|true)"|'(?:block|true)')/i.test(
      block,
    ) ||
    /\\begin\{|\\displaystyle|\n/.test(tex);
  return { tex, display };
}

function texMarkdown(tex: string, display: boolean): string {
  if (/^(?:\\\(|\\\[|\$\$|\$)/.test(tex)) {
    return tex;
  }
  return display ? `\n\n\\[${tex}\\]\n\n` : `\\(${tex}\\)`;
}

/** Replace KaTeX/MathJax containers that carry a TeX annotation. */
function replaceMath(
  html: string,
  tagName: string,
  isMathOpening: (opening: string) => boolean,
  parts: string[],
  state: ConversionState,
): string {
  const openPattern = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  const openings: Array<{ start: number; tag: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = openPattern.exec(html)) !== null) {
    openings.push({ start: match.index, tag: match[0] });
  }
  let result = html;
  let delta = 0;
  let coveredUntil = -1;
  for (const opening of openings) {
    // An outer KaTeX display wrapper owns its inner `.katex` span.
    if (opening.start < coveredUntil || !isMathOpening(opening.tag)) {
      continue;
    }
    const start = opening.start + delta;
    const end = balancedElementEnd(result, tagName, start);
    if (end < 0) {
      continue;
    }
    const block = result.slice(start, end);
    const math = annotationTex(block);
    if (math === null) {
      continue;
    }
    const replacement = partToken(parts, texMarkdown(math.tex, math.display));
    result = `${result.slice(0, start)}${replacement}${result.slice(end)}`;
    delta += replacement.length - block.length;
    coveredUntil = opening.start + block.length;
    state.formatted = true;
  }
  return result;
}

function isKatexOpening(opening: string): boolean {
  const match = /class\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(opening);
  const classes = (match?.[1] ?? match?.[2] ?? "").split(/\s+/);
  return classes.includes("katex") || classes.includes("katex-display");
}

/** Table cells keep inline Markdown, but a pipe must be escaped. */
function tableCellText(html: string): string {
  return decodeHtmlEntities(
    html.replace(/<br\b[^>]*>/gi, "<br>").replace(ANY_TAG, ""),
  )
    .replace(/\s+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function tableToMarkdown(block: string): string | null {
  const caption = /<caption\b[^>]*>([\s\S]*?)<\/caption\s*>/i.exec(block);
  const rows: Array<Array<{ header: boolean; text: string }>> = [];
  const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi;
  let row: RegExpExecArray | null;
  while ((row = rowPattern.exec(block)) !== null) {
    const cells: Array<{ header: boolean; text: string }> = [];
    const cellPattern = /<(td|th)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
    let cell: RegExpExecArray | null;
    while ((cell = cellPattern.exec(row[1] ?? "")) !== null) {
      cells.push({
        header: (cell[1] ?? "").toLowerCase() === "th",
        text: tableCellText(cell[2] ?? ""),
      });
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  if (rows.length === 0) {
    return null;
  }
  const width = Math.max(...rows.map((cells) => cells.length));
  const headerIndex = rows.findIndex((cells) =>
    cells.some((cell) => cell.header),
  );
  const selectedHeader = headerIndex >= 0 ? headerIndex : 0;
  const header = rows[selectedHeader] ?? [];
  const pad = (cells: Array<{ text: string }>): string[] =>
    Array.from({ length: width }, (_item, index) => cells[index]?.text ?? "");
  const lines: string[] = [];
  const captionText = caption === null ? "" : tableCellText(caption[1] ?? "");
  if (captionText !== "") {
    lines.push(`*${captionText}*`, "");
  }
  lines.push(`| ${pad(header).join(" | ")} |`);
  lines.push(`| ${Array.from({ length: width }, () => "---").join(" | ")} |`);
  for (const [index, cells] of rows.entries()) {
    if (index === selectedHeader) {
      continue;
    }
    lines.push(`| ${pad(cells).join(" | ")} |`);
  }
  return `\n\n${lines.join("\n")}\n\n`;
}

/** Convert one inline tag pair (strong, em, del) innermost first. */
function replaceInlinePairs(
  value: string,
  tags: string,
  marker: string,
  state: ConversionState,
): string {
  const pattern = new RegExp(
    `<(${tags})\\b[^>]*>([^<]*)<\\/\\1\\s*>`,
    "gi",
  );
  let previous = "";
  let text = value;
  while (previous !== text) {
    previous = text;
    text = text.replace(pattern, (_match, _tag, inner: string) => {
      const leading = /^\s*/.exec(inner)?.[0] ?? "";
      const trailing = /\s*$/.exec(inner)?.[0] ?? "";
      const core = inner.slice(leading.length, inner.length - trailing.length);
      if (core === "") {
        return inner;
      }
      state.formatted = true;
      return `${leading}${marker}${core}${marker}${trailing}`;
    });
  }
  return text;
}

/** Turn ul/ol/li tags into Markdown list markers with simple nesting. */
function convertLists(value: string, state: ConversionState): string {
  const tagPattern = /<(\/?)(ul|ol)\b[^>]*>|<li\b[^>]*>|<\/li\s*>/gi;
  const stack: Array<{ kind: "ul" | "ol"; index: number }> = [];
  let result = "";
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(value)) !== null) {
    result += value.slice(last, match.index);
    last = match.index + match[0].length;
    state.formatted = true;
    if (/^<li\b/i.test(match[0])) {
      const depth = Math.max(0, stack.length - 1);
      const current = stack[stack.length - 1];
      const marker =
        current?.kind === "ol"
          ? `${(current.index += 1)}. `
          : "- ";
      result += `\n${"  ".repeat(depth)}${marker}`;
    } else if (/^<\/li/i.test(match[0])) {
      continue;
    } else if (match[1] === "") {
      const kind = (match[2] ?? "ul").toLowerCase() as "ul" | "ol";
      if (stack.length === 0) {
        result += "\n\n";
      } else {
        result += "\n";
      }
      stack.push({ kind, index: 0 });
    } else {
      stack.pop();
      result += stack.length === 0 ? "\n\n" : "\n";
    }
  }
  result += value.slice(last);
  return result;
}

function replaceBlockquotes(value: string, state: ConversionState): string {
  return value.replace(
    /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote\s*>/gi,
    (_match, inner: string) => {
      const body = inner.trim();
      if (body === "") {
        return "";
      }
      state.formatted = true;
      const quoted = body
        .split("\n")
        .map((line) => (line.trim() === "" ? ">" : `> ${line.trim()}`))
        .join("\n");
      return `\n\n${quoted}\n\n`;
    },
  );
}

export function pastedHtmlToMarkdown(html: string): string | null {
  if (!html.trim()) {
    return null;
  }
  const state: ConversionState = { formatted: false };
  const images: string[] = [];
  const links: string[] = [];
  const parts: string[] = [];

  let rest = html
    .replace(COMMENT_BLOCK, "")
    .replace(SCRIPT_BLOCK, "")
    .replace(STYLE_BLOCK, "")
    .replace(HEAD_BLOCK, "");

  rest = replaceMath(rest, "span", isKatexOpening, parts, state);
  rest = replaceMath(rest, "mjx-container", () => true, parts, state);
  // Plain MathML (no KaTeX/MathJax wrapper) still carries the TeX annotation.
  rest = replaceMath(rest, "math", () => true, parts, state);

  rest = replaceBlocks(
    rest,
    "pre",
    (block) => {
      const markdown = fencedCodeMarkdown(block);
      return markdown === "" ? null : partToken(parts, markdown);
    },
    state,
  );

  rest = rest.replace(CODE_TAG, (_match, inner: string) => {
    const markdown = codeSpanMarkdown(inner);
    if (markdown === "") {
      return "";
    }
    state.formatted = true;
    return partToken(parts, markdown);
  });

  rest = rest.replace(IMG_TAG, (tag) => {
    const markdown = imageMarkdown(tag);
    if (markdown === null) {
      return "";
    }
    const index = images.push(markdown) - 1;
    state.formatted = true;
    return `\u0000IMG${index}\u0000`;
  });

  rest = rest.replace(
    ANCHOR_TAG,
    (_match, attributes: string, inner: string) => {
      // An image token inside the anchor is already a card image.
      if (inner.includes("\u0000IMG")) {
        return inner;
      }
      const raw = parseAttributes(attributes).get("href");
      const href =
        raw === undefined
          ? null
          : safeLinkHref(decodeHtmlEntities(raw).trim());
      if (href === null) {
        return inner;
      }
      const text = decodeHtmlEntities(inner.replace(ANY_TAG, ""))
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[\\[\]]/g, "\\$&");
      const label = text === "" ? href : text;
      const index = links.push(`[${label}](<${href.replace(/[<>]/g, "")}>)`) - 1;
      state.formatted = true;
      return `\u0000LINK${index}\u0000`;
    },
  );

  // Keep the inline HTML the card renderer already sanitizes and Markdown
  // cannot express. The tags become part tokens so the final tag strip leaves
  // them intact while their content still takes part in inline formatting.
  const inlineTagPattern = new RegExp(
    `</?(?:${INLINE_TAGS.join("|")})\\b[^>]*>`,
    "gi",
  );
  rest = rest.replace(inlineTagPattern, (tag) => {
    const name = /^<\/?([a-z]+)/i.exec(tag)?.[1]?.toLowerCase();
    if (name === undefined) {
      return "";
    }
    state.formatted = true;
    return partToken(parts, `<${tag.startsWith("</") ? "/" : ""}${name}>`);
  });

  // Cross-tag nesting, such as `<strong>a <em>b</em></strong>`, needs another
  // pass after the inner tag becomes Markdown. Run this before table extraction
  // so emphasis inside a cell survives into the GFM table.
  let previous = "";
  while (previous !== rest) {
    previous = rest;
    rest = replaceInlinePairs(rest, "strong|b", "**", state);
    rest = replaceInlinePairs(rest, "em|i", "*", state);
    rest = replaceInlinePairs(rest, "del|s|strike", "~~", state);
  }

  rest = replaceBlocks(
    rest,
    "table",
    (block) => {
      const markdown = tableToMarkdown(block);
      return markdown === null ? null : partToken(parts, markdown);
    },
    state,
  );

  rest = rest.replace(/<h([1-6])\b[^>]*>/gi, (_match, level: string) => {
    state.formatted = true;
    return `\n\n${"#".repeat(Number(level))} `;
  });
  rest = rest.replace(/<\/h[1-6]\s*>/gi, "\n\n");

  rest = convertLists(rest, state);
  rest = replaceBlockquotes(rest, state);

  rest = rest.replace(HR_TAG, () => {
    state.formatted = true;
    return "\n\n---\n\n";
  });
  rest = rest.replace(BR_TAG, () => {
    state.formatted = true;
    return "\n";
  });
  rest = rest.replace(CELL_CLOSE, " ");
  rest = rest.replace(BLOCK_CLOSE, "\n\n");
  rest = rest.replace(ANY_TAG, "");

  if (!state.formatted) {
    return null;
  }

  let text = decodeHtmlEntities(rest)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  text = text
    .replace(IMAGE_TOKEN, (_match, index: string) => {
      return `\n\n${images[Number(index)] ?? ""}\n\n`;
    })
    .replace(LINK_TOKEN, (_match, index: string) => {
      return links[Number(index)] ?? "";
    });
  text = restoreParts(text, parts).trim();

  return text === "" ? null : text;
}

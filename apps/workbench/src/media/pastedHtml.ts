/**
 * Turn clipboard `text/html` from a rendered answer into field Markdown.
 *
 * Browsers put every image in a copied selection into the HTML fragment as an
 * `<img src>`. When the source is a remote `https:` picture (a rendered answer
 * often shows web images this way), the field can keep a normal Markdown image
 * reference instead of losing the picture on the plain-text fallback. Inline
 * SVG and `data:` images stay with `pastedDiagram.ts`, which uploads them as
 * media; this module only handles remote links.
 *
 * DOM-free so it can run in the Node test environment.
 */

const IMG_TAG = /<img\b[^>]*>/gi;
const ANCHOR_TAG = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
const COMMENT_BLOCK = /<!--[\s\S]*?-->/g;
const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi;
const HEAD_BLOCK = /<head\b[^>]*>[\s\S]*?<\/head\s*>/gi;
const BR_TAG = /<br\b[^>]*>/gi;
const LIST_ITEM_OPEN = /<li\b[^>]*>/gi;
const CELL_CLOSE = /<\/(?:td|th)\s*>/gi;
const BLOCK_CLOSE =
  /<\/(?:p|div|li|tr|h[1-6]|figure|figcaption|blockquote|pre|ul|ol|table|thead|tbody|section|article|header|footer|dd|dt)\s*>/gi;
const ANY_TAG = /<\/?[a-zA-Z][^>]*>/g;
const ATTRIBUTE = /([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const LENGTH = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:px)?\s*$/;
const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]+));/gi;
const IMAGE_TOKEN = /\u0000IMG(\d+)\u0000/g;
const LINK_TOKEN = /\u0000LINK(\d+)\u0000/g;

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

/**
 * Field Markdown for a copied rich-text fragment that carries at least one
 * remote image. Returns null when the fragment has none, so the caller can
 * fall through to the ordinary plain-text paste.
 */
export function pastedHtmlToMarkdown(html: string): string | null {
  if (!html.trim()) {
    return null;
  }
  let rest = html
    .replace(COMMENT_BLOCK, "")
    .replace(SCRIPT_BLOCK, "")
    .replace(STYLE_BLOCK, "")
    .replace(HEAD_BLOCK, "");

  const images: string[] = [];
  rest = rest.replace(IMG_TAG, (tag) => {
    const markdown = imageMarkdown(tag);
    if (markdown === null) {
      return "";
    }
    const token = `\u0000IMG${images.length}\u0000`;
    images.push(markdown);
    return token;
  });
  if (images.length === 0) {
    return null;
  }

  const links: string[] = [];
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
      links.push(`[${label}](<${href.replace(/[<>]/g, "")}>)`);
      return `\u0000LINK${links.length - 1}\u0000`;
    },
  );

  rest = rest
    .replace(BR_TAG, "\n")
    .replace(LIST_ITEM_OPEN, "- ")
    .replace(CELL_CLOSE, " ")
    .replace(BLOCK_CLOSE, "\n\n")
    .replace(ANY_TAG, "");
  rest = decodeHtmlEntities(rest);
  rest = rest
    .replace(
      IMAGE_TOKEN,
      (_match, index: string) => `\n\n${images[Number(index)] ?? ""}\n\n`,
    )
    .replace(LINK_TOKEN, (_match, index: string) => links[Number(index)] ?? "");

  const normalized = rest
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return normalized === "" ? null : normalized;
}

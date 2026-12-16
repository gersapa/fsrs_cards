import { defaultSchema } from "rehype-sanitize";

import { isMediaUrl } from "../media/mediaSource";

/** Closed class vocabulary for card text. Content may only use these names. */
export const CARD_COLOR_CLASSES = [
  "c-red",
  "c-green",
  "c-blue",
  "c-amber",
  "c-muted",
] as const;

export const CARD_HIGHLIGHT_CLASSES = [
  "hl-yellow",
  "hl-green",
  "hl-blue",
  "hl-red",
  "hl-orange",
] as const;

export const CARD_ALIGN_CLASSES = [
  "align-left",
  "align-center",
  "align-right",
  "align-justify",
] as const;

export const CARD_CLASSES = [
  ...CARD_COLOR_CLASSES,
  ...CARD_HIGHLIGHT_CLASSES,
  ...CARD_ALIGN_CLASSES,
];

/** Inline-only elements for choice rows and short inline runs. */
export const CARD_INLINE_ELEMENTS = [
  "a",
  "b",
  "strong",
  "i",
  "em",
  "del",
  "s",
  "strike",
  "ins",
  "u",
  "mark",
  "sub",
  "sup",
  "span",
  "br",
  "img",
  "code",
  "p",
];

const LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** Absolute links only; a card never navigates the desktop webview itself. */
export function isSafeLinkUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return LINK_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

/** Card links may be external or point at a library image. */
export function isSafeCardLinkUrl(url: string): boolean {
  return isMediaUrl(url) || isSafeLinkUrl(url);
}

/** Remote images must be absolute https URLs. */
export function isSafeImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname !== "";
  } catch {
    return false;
  }
}

/** Card images may be remote HTTPS URLs or library-local `media:` references. */
export function isSafeCardImageUrl(url: string): boolean {
  return isMediaUrl(url) || isSafeImageUrl(url);
}

const IMAGE_LINK_HOSTS = [
  /^images\.openai\.com$/i,
  /(^|\.)oaiusercontent\.com$/i,
];
const IMAGE_LINK_PATH = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i;

/**
 * A plain link that points straight at a remote picture (a rendered answer
 * often copies its inline pictures as links). Card text renders these as the
 * image, like the answer did; the link stays the fallback when loading fails.
 */
export function isLikelyImageLink(url: string): boolean {
  if (!isSafeImageUrl(url)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    if (IMAGE_LINK_HOSTS.some((pattern) => pattern.test(parsed.hostname))) {
      return true;
    }
    if (IMAGE_LINK_PATH.test(parsed.pathname)) {
      return true;
    }
    return parsed.searchParams.get("purpose") === "inline";
  } catch {
    return false;
  }
}

/** Accept a bare domain and return a safe absolute URL, or null. */
export function normalizeExternalUrl(
  value: string,
  kind: "link" | "image",
): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  return (kind === "image" ? isSafeImageUrl(candidate) : isSafeLinkUrl(candidate))
    ? candidate
    : null;
}

/** `react-markdown` URL hook: drop unsafe link/image sources early. */
export function cardUrlTransform(url: string, key: string): string {
  if (key === "src") {
    return isSafeCardImageUrl(url) ? url : "";
  }
  if (key === "href") {
    return isSafeCardLinkUrl(url) ? url : "";
  }
  return url;
}

/**
 * Sanitizer schema. Raw HTML is parsed first, then reduced to this allowlist.
 * `style`, `id`, event handlers and arbitrary classes are never allowed; the
 * semantic classes above are the only styling surface imported content has.
 */
export const cardSanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...new Set([
      ...(defaultSchema.tagNames ?? []),
      "u",
      "mark",
      "sub",
      "sup",
      "span",
      "div",
      "p",
      "img",
    ]),
  ],
  attributes: {
    ...(defaultSchema.attributes ?? {}),
    a: ["href", "title"],
    img: ["src", "alt", "title"],
    span: [["className", ...CARD_CLASSES]],
    mark: [["className", ...CARD_CLASSES]],
    div: [["className", ...CARD_CLASSES]],
    p: [["className", ...CARD_CLASSES]],
    code: [["className", /^language-./]],
  },
  protocols: {
    ...(defaultSchema.protocols ?? {}),
    href: ["http", "https", "mailto", "media"],
    src: ["https", "media"],
  },
};

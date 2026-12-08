/**
 * Turn a diagram copied from a page (typically ChatGPT) into a media File.
 *
 * The clipboard's `text/html` carries the rendered diagram as an inline
 * `<svg>` or a `data:` image. Card fields never hold raw SVG: the file is
 * uploaded and referenced as `media:<uuid>`, so the browser renders it in the
 * restricted SVG-as-image mode and the field stays clean Markdown.
 *
 * The helpers here are DOM-free so they can be unit-tested in Node.
 */

export interface PastedDiagramResult {
  /** `none` falls through to plain text; `unsupported` suppresses it. */
  status: "none" | "ready" | "unsupported";
  files: File[];
}

export interface NormalizedSvg {
  markup: string;
  width: number;
  height: number;
}

/** Copied rich text often brings 16–24 px UI icons alongside the diagram. */
const MIN_DIAGRAM_EDGE = 32;

const SVG_START = /<svg(?=[\s/>])/gi;
const SVG_TOKEN = /<svg(?=[\s/>])|<\/svg\s*>/gi;
const SVG_OPEN_TAG = /<svg\b[^>]*>/i;
const ATTRIBUTE = /([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const LENGTH = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?:px)?\s*$/;
const VIEWBOX_SPLIT = /[\s,]+/;
const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const SCRIPT_EMPTY = /<script\b[^>]*\/>/gi;
const EVENT_ATTRIBUTE = /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const JAVASCRIPT_URL = /javascript\s*:/gi;
const IMAGE_SOURCE = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

const MAX_EDGE = 4096;
const MAX_PIXELS = 50_000_000;
const BACKGROUND = "#ffffff";

function findSvgStart(html: string, from: number): number {
  SVG_START.lastIndex = from;
  const match = SVG_START.exec(html);
  return match === null ? -1 : match.index;
}

function findSvgEnd(html: string, start: number): number {
  SVG_TOKEN.lastIndex = start;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = SVG_TOKEN.exec(html)) !== null) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) {
        return match.index + match[0].length;
      }
    } else {
      depth += 1;
    }
  }
  return -1;
}

/** Every outer `<svg>...</svg>` block in the clipboard HTML, in order. */
export function findSvgMarkup(html: string): string[] {
  const found: string[] = [];
  let from = 0;
  while (from < html.length) {
    const start = findSvgStart(html, from);
    if (start < 0) {
      break;
    }
    const end = findSvgEnd(html, start);
    if (end < 0) {
      break;
    }
    found.push(html.slice(start, end));
    from = end;
  }
  return found;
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
    const value = match[2] ?? match[3] ?? "";
    attributes.set(name.toLowerCase(), value);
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

function parseViewBox(value: string | undefined): number[] | null {
  if (value === undefined) {
    return null;
  }
  const parts = value
    .trim()
    .split(VIEWBOX_SPLIT)
    .filter((part) => part !== "");
  if (parts.length !== 4) {
    return null;
  }
  const numbers = parts.map(Number);
  if (!numbers.every((number) => Number.isFinite(number))) {
    return null;
  }
  const width = numbers[2] ?? 0;
  const height = numbers[3] ?? 0;
  return width > 0 && height > 0 ? numbers : null;
}

function setAttribute(tag: string, name: string, value: string): string {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, "i");
  if (pattern.test(tag)) {
    return tag.replace(pattern, `${name}="${value}"`);
  }
  const selfClosing = /\/\s*>$/.test(tag);
  const body = selfClosing ? tag.replace(/\/\s*>$/, "") : tag.slice(0, -1);
  return `${body} ${name}="${value}"${selfClosing ? "/>" : ">"}`;
}

function scaleDimensions(
  width: number,
  height: number,
): { width: number; height: number } | null {
  let nextWidth = width;
  let nextHeight = height;
  const edge = Math.max(nextWidth, nextHeight);
  if (edge > MAX_EDGE) {
    const factor = MAX_EDGE / edge;
    nextWidth *= factor;
    nextHeight *= factor;
  }
  if (nextWidth * nextHeight > MAX_PIXELS) {
    return null;
  }
  return {
    width: Math.max(1, Math.round(nextWidth)),
    height: Math.max(1, Math.round(nextHeight)),
  };
}

/**
 * Normalize one SVG block into a standalone file with explicit dimensions and
 * a light background. Returns null when no usable size can be found.
 */
export function normalizeSvgMarkup(markup: string): NormalizedSvg | null {
  const cleaned = markup
    .replace(SCRIPT_BLOCK, "")
    .replace(SCRIPT_EMPTY, "")
    .replace(EVENT_ATTRIBUTE, "")
    .replace(JAVASCRIPT_URL, "#")
    .trim();
  const open = SVG_OPEN_TAG.exec(cleaned);
  if (open === null) {
    return null;
  }
  const attributes = parseAttributes(open[0]);
  const viewBox = parseViewBox(attributes.get("viewbox"));
  let width = parseLength(attributes.get("width"));
  let height = parseLength(attributes.get("height"));
  let box = viewBox;
  if (box === null && width !== null && height !== null) {
    box = [0, 0, width, height];
  }
  if (width === null || height === null) {
    if (box === null) {
      return null;
    }
    width = box[2] ?? 0;
    height = box[3] ?? 0;
  }
  if (box === null) {
    return null;
  }
  const size = scaleDimensions(width, height);
  if (size === null) {
    return null;
  }

  let tag = open[0];
  tag = setAttribute(tag, "width", String(size.width));
  tag = setAttribute(tag, "height", String(size.height));
  if (viewBox === null) {
    tag = setAttribute(
      tag,
      "viewBox",
      `0 0 ${box[2] ?? size.width} ${box[3] ?? size.height}`,
    );
  }
  if (!attributes.has("xmlns")) {
    tag = setAttribute(tag, "xmlns", "http://www.w3.org/2000/svg");
  }

  const background =
    `<rect x="${box[0] ?? 0}" y="${box[1] ?? 0}" ` +
    `width="${box[2] ?? size.width}" height="${box[3] ?? size.height}" ` +
    `fill="${BACKGROUND}"/>`;
  const rest = cleaned.slice(open.index + open[0].length);
  return {
    markup: `<?xml version="1.0" encoding="UTF-8"?>\n${tag}${background}${rest}`,
    width: size.width,
    height: size.height,
  };
}

function diagramFile(normalized: NormalizedSvg): File | null {
  if (
    normalized.width < MIN_DIAGRAM_EDGE &&
    normalized.height < MIN_DIAGRAM_EDGE
  ) {
    return null;
  }
  return new File([normalized.markup], "diagram.svg", {
    type: "image/svg+xml",
  });
}

interface DataImage {
  mime: string;
  bytes: Uint8Array;
}

function decodeBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeDataImage(source: string): DataImage | null {
  const match = /^data:([^,;]+)(;[^,]*)?,(.*)$/is.exec(source);
  if (match === null) {
    return null;
  }
  const mime = (match[1] ?? "").toLowerCase();
  if (
    mime !== "image/png" &&
    mime !== "image/jpeg" &&
    mime !== "image/webp" &&
    mime !== "image/svg+xml"
  ) {
    return null;
  }
  const parameters = match[2] ?? "";
  const payload = match[3] ?? "";
  if (/;\s*base64/i.test(parameters)) {
    const bytes = decodeBase64(payload);
    return bytes === null ? null : { mime, bytes };
  }
  try {
    const text = decodeURIComponent(payload);
    return {
      mime,
      bytes: new TextEncoder().encode(text),
    };
  } catch {
    return null;
  }
}

function fileFromDataImage(image: DataImage): File | null {
  if (image.mime === "image/svg+xml") {
    const markup = new TextDecoder().decode(image.bytes);
    const normalized = normalizeSvgMarkup(markup);
    return normalized === null ? null : diagramFile(normalized);
  }
  const extension =
    image.mime === "image/png"
      ? "png"
      : image.mime === "image/webp"
        ? "webp"
        : "jpg";
  return new File(
    [image.bytes as BlobPart],
    `pasted-image.${extension}`,
    { type: image.mime },
  );
}

/** Files for every inline SVG and data-URL image in the pasted HTML. */
export function extractPastedDiagrams(html: string): PastedDiagramResult {
  if (!html.trim()) {
    return { status: "none", files: [] };
  }
  const files: File[] = [];
  let unsupported = false;

  for (const markup of findSvgMarkup(html)) {
    const normalized = normalizeSvgMarkup(markup);
    if (normalized === null) {
      unsupported = true;
      continue;
    }
    const file = diagramFile(normalized);
    if (file !== null) {
      files.push(file);
    }
    // A filtered icon is neither a diagram nor a reason to block text paste.
  }

  IMAGE_SOURCE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMAGE_SOURCE.exec(html)) !== null) {
    const source = match[1] ?? match[2] ?? "";
    if (!source.toLowerCase().startsWith("data:image/")) {
      continue;
    }
    const image = decodeDataImage(source);
    if (image === null) {
      unsupported = true;
      continue;
    }
    const file = fileFromDataImage(image);
    if (file === null) {
      unsupported = true;
    } else {
      files.push(file);
    }
  }

  if (files.length > 0) {
    return { status: "ready", files };
  }
  return { status: unsupported ? "unsupported" : "none", files: [] };
}

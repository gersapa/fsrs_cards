/**
 * Derive a document title from the first line of its Markdown body that has
 * visible text. Used only to fill an empty title once; a non-empty title is
 * never overwritten.
 */

const TITLE_MAX_LENGTH = 200;
const ELLIPSIS = "…";

function stripInlineMarkdown(line: string): string {
  let text = line;
  // Escaped punctuation renders literally; drop the backslash.
  text = text.replace(/\\([\\`*_{}\[\]()#+\-.!>~|])/g, "$1");
  // Images keep their alt text; an image without alt disappears.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  // Links keep their label; reference links too.
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1");
  // Autolinks render their URL.
  text = text.replace(/<((?:https?:\/\/|mailto:)[^>]+)>/gi, "$1");
  // Inline code keeps its contents.
  text = text.replace(/`+([^`]*)`+/g, "$1");
  // Emphasis and strikethrough markers.
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(/~~([^~]+)~~/g, "$1");
  text = text.replace(/\*([^*]+)\*/g, "$1");
  text = text.replace(/(^|[^\w])_([^_]+)_(?=[^\w]|$)/g, "$1$2");
  // Drop any remaining HTML tags, keeping their text content.
  text = text.replace(/<[^>]+>/g, "");
  return text.replace(/\s+/g, " ").trim();
}

function isThematicBreak(line: string): boolean {
  return /^([-*_])(?:\s*\1){2,}$/.test(line);
}

function cleanLine(rawLine: string): string {
  let line = rawLine.trim();
  if (line === "") {
    return "";
  }
  // Fenced code markers have no visible text; let the next line supply it.
  if (/^(`{3,}|~{3,})/.test(line)) {
    return "";
  }
  // Blockquote markers can repeat or nest.
  while (line.startsWith(">")) {
    line = line.slice(1).trimStart();
  }
  if (isThematicBreak(line)) {
    return "";
  }
  // ATX heading marker.
  line = line.replace(/^#{1,6}(?:\s+|$)/, "");
  if (isThematicBreak(line)) {
    return "";
  }
  // List markers, task boxes, and nested list markers.
  let previous = "";
  while (line !== previous) {
    previous = line;
    line = line.replace(/^(?:[-*+]|\d+[.)])\s+/, "");
    line = line.replace(/^\[[ xX]\]\s*/, "");
  }
  if (isThematicBreak(line)) {
    return "";
  }
  return stripInlineMarkdown(line);
}

function truncateTitle(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= TITLE_MAX_LENGTH) {
    return text;
  }
  const budget = TITLE_MAX_LENGTH - Array.from(ELLIPSIS).length;
  let cut = chars.slice(0, budget);
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > 0) {
    cut = cut.slice(0, lastSpace);
  }
  const trimmed = cut.join("").trimEnd();
  return trimmed === "" ? "" : `${trimmed}${ELLIPSIS}`;
}

export function deriveTitleFromBody(body: string): string {
  for (const rawLine of body.split(/\r?\n/)) {
    const cleaned = cleanLine(rawLine);
    if (cleaned !== "") {
      return truncateTitle(cleaned);
    }
  }
  return "";
}

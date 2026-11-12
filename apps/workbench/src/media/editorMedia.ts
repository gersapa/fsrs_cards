/** Helpers for picking images and inserting `media:` references. */

import { mediaUrl } from "./mediaSource";

export const MEDIA_ACCEPT = "image/png,image/jpeg,image/webp";
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

const SUPPORTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function isSupportedImageFile(file: File): boolean {
  return (
    SUPPORTED_TYPES.has(file.type) &&
    file.size > 0 &&
    file.size <= MAX_MEDIA_BYTES
  );
}

export function pickMediaFiles(files: Iterable<File>): {
  accepted: File[];
  rejected: File[];
} {
  const accepted: File[] = [];
  const rejected: File[] = [];
  for (const file of files) {
    if (isSupportedImageFile(file)) {
      accepted.push(file);
    } else {
      rejected.push(file);
    }
  }
  return { accepted, rejected };
}

export function mediaRejectionHint(rejected: readonly File[]): string | null {
  if (rejected.length === 0) {
    return null;
  }
  return "Use PNG, JPEG, or WebP images up to 10 MB; unsupported files were skipped.";
}

export function mediaAltFromName(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "image";
  const withoutExtension = base.replace(/\.[^.]+$/, "");
  const cleaned = withoutExtension.replace(/[[\]\r\n]/g, "").trim();
  return (cleaned || "image").slice(0, 120);
}

export function mediaMarkdown(alt: string, mediaId: string): string {
  return `![${alt}](media:${mediaId})`;
}

export function joinMediaMarkdown(
  entries: readonly { alt: string; mediaId: string }[],
): string {
  return entries
    .map((entry) => mediaMarkdown(entry.alt, entry.mediaId))
    .join("\n\n");
}

/** Collapse a selection to one line and escape inline Markdown punctuation. */
export function mediaLinkText(value: string): string {
  // Cap before escaping so the slice cannot cut an escape pair in half.
  const collapsed = value.replace(/\s+/g, " ").trim().slice(0, 300);
  return collapsed.replace(/([\\`*_[\]{}()#!|~<>])/g, "\\$1");
}

/**
 * A link whose target is a library image. The selected text stays visible on
 * the card face; clicking it opens the image in a floating window.
 */
export function mediaLinkMarkdown(label: string, mediaId: string): string {
  const text = mediaLinkText(label) || "image";
  return `[${text}](${mediaUrl(mediaId)})`;
}

/**
 * A double-click in a textarea often includes the following space. Inline
 * actions (formatting, links) should replace only the words and leave that
 * whitespace in place, so trim the bounds before they are used.
 */
export function trimSelectionWhitespace(
  value: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const boundedStart = Math.max(0, Math.min(start, value.length));
  const boundedEnd = Math.max(boundedStart, Math.min(end, value.length));
  const selected = value.slice(boundedStart, boundedEnd);
  if (selected.trim() === "") {
    return { start: boundedStart, end: boundedStart };
  }
  const leading = selected.length - selected.trimStart().length;
  const trailing = selected.length - selected.trimEnd().length;
  return {
    start: boundedStart + leading,
    end: boundedEnd - trailing,
  };
}

/** A textarea selection captured before an asynchronous upload starts. */
export interface TextInsertionTarget {
  start: number;
  end: number;
  snapshot: string;
}

export function captureTextInsertion(
  element:
    | Pick<HTMLTextAreaElement, "selectionStart" | "selectionEnd">
    | null
    | undefined,
  value: string,
): TextInsertionTarget {
  return {
    start: element?.selectionStart ?? value.length,
    end: element?.selectionEnd ?? value.length,
    snapshot: value,
  };
}

/**
 * Insert at the captured selection, or append when the field changed while an
 * upload was in flight. Shared by the Note Editor and Fast Add.
 */
export function applyTextInsertion(
  value: string,
  target: TextInsertionTarget,
  text: string,
): { value: string; caret: number } {
  if (value !== target.snapshot) {
    const separator = value && !value.endsWith("\n") ? "\n\n" : "";
    const next = `${value}${separator}${text}`;
    return { value: next, caret: next.length };
  }
  const length = value.length;
  const start = Math.max(0, Math.min(target.start, length));
  const end = Math.max(start, Math.min(target.end, length));
  return {
    value: `${value.slice(0, start)}${text}${value.slice(end)}`,
    caret: start + text.length,
  };
}

const MEDIA_REFERENCE_PATTERN =
  /!\[[^\]]*\]\(media:[^)]+\)|<img\b[^>]*\bsrc=["']media:[^"']+["'][^>]*>/gi;
const MEDIA_LINK_PATTERN = /\[([^\]]*)\]\(\s*media:[^)]+\)/gi;

/**
 * Remove media targets for semantic-suggestion input only. An image reference
 * disappears; a media link keeps its visible text.
 */
export function stripMediaReferences(text: string): string {
  return text
    .replace(MEDIA_REFERENCE_PATTERN, " ")
    .replace(MEDIA_LINK_PATTERN, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

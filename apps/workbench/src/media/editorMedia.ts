/** Helpers for picking media and inserting `media:` references. */

import { mediaUrl } from "./mediaSource";

export const IMAGE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/svg+xml";
export const VIDEO_ACCEPT = "video/mp4";
export const AUDIO_ACCEPT =
  "audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac," +
  "audio/ogg,audio/flac,audio/x-flac";
export const MEDIA_ACCEPT = [
  IMAGE_ACCEPT,
  VIDEO_ACCEPT,
  AUDIO_ACCEPT,
  ".png,.jpg,.jpeg,.webp,.svg,.mp4,.mp3,.wav,.m4a,.aac,.ogg,.flac",
].join(",");

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 80 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
/** The image cap under its older name. */
export const MAX_MEDIA_BYTES = MAX_IMAGE_BYTES;

export type UploadMediaKind = "image" | "video" | "audio";

const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
]);
const VIDEO_TYPES = new Set(["video/mp4"]);
const AUDIO_TYPES = new Set([
  "audio/mpeg",
  "audio/wav",
  "audio/mp4",
  "audio/aac",
  "audio/ogg",
  "audio/flac",
]);

/** Vendor aliases and extension fallbacks for browsers with poor metadata. */
const MIME_ALIASES: Record<string, string> = {
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-flac": "audio/flac",
  "audio/mp3": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/x-aac": "audio/aac",
  "audio/x-ogg": "audio/ogg",
  "application/ogg": "audio/ogg",
  "video/x-mp4": "video/mp4",
};

const EXTENSION_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

export function extensionOf(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? name;
  const match = /\.([^.]+)$/.exec(base);
  return match?.[1]?.toLowerCase() ?? "";
}

/** Canonical MIME for a picked file, or null when the type is unknown. */
export function normalizeMediaMime(file: File): string | null {
  const declared = file.type.trim().toLowerCase();
  const normalized = MIME_ALIASES[declared] ?? declared;
  if (normalized !== "" && normalized !== "application/octet-stream") {
    return normalized;
  }
  return EXTENSION_TYPES[extensionOf(file.name)] ?? null;
}

export function mediaKindOf(mimeType: string | null): UploadMediaKind | null {
  if (mimeType === null) {
    return null;
  }
  if (IMAGE_TYPES.has(mimeType)) {
    return "image";
  }
  if (VIDEO_TYPES.has(mimeType)) {
    return "video";
  }
  if (AUDIO_TYPES.has(mimeType)) {
    return "audio";
  }
  return null;
}

export function mediaKindForFile(file: File): UploadMediaKind | null {
  return mediaKindOf(normalizeMediaMime(file));
}

export function maxBytesForKind(kind: UploadMediaKind): number {
  if (kind === "video") {
    return MAX_VIDEO_BYTES;
  }
  if (kind === "audio") {
    return MAX_AUDIO_BYTES;
  }
  return MAX_IMAGE_BYTES;
}

export interface MediaPickOptions {
  allowVideo?: boolean;
  allowAudio?: boolean;
}

export function isSupportedImageFile(file: File): boolean {
  const kind = mediaKindForFile(file);
  return (
    kind === "image" &&
    file.size > 0 &&
    file.size <= MAX_IMAGE_BYTES
  );
}

export function isSupportedMediaFile(
  file: File,
  options: MediaPickOptions = {},
): boolean {
  const kind = mediaKindForFile(file);
  if (kind === null) {
    return false;
  }
  if (kind === "video" && options.allowVideo === false) {
    return false;
  }
  if (kind === "audio" && options.allowAudio === false) {
    return false;
  }
  return file.size > 0 && file.size <= maxBytesForKind(kind);
}

export function pickMediaFiles(
  files: Iterable<File>,
  options: MediaPickOptions = {},
): {
  accepted: File[];
  rejected: File[];
} {
  const accepted: File[] = [];
  const rejected: File[] = [];
  for (const file of files) {
    if (isSupportedMediaFile(file, options)) {
      accepted.push(file);
    } else {
      rejected.push(file);
    }
  }
  return { accepted, rejected };
}

export function mediaRejectionHint(
  rejected: readonly File[],
  options: MediaPickOptions = {},
): string | null {
  if (rejected.length === 0) {
    return null;
  }
  const parts = [
    "PNG, JPEG, WebP, or SVG images up to 10 MB",
    ...(options.allowVideo === false
      ? []
      : ["MP4 videos up to 250 MB"]),
    ...(options.allowAudio === false
      ? []
      : ["MP3, WAV, M4A, AAC, OGG, or FLAC audio up to 80 MB"]),
  ];
  return `Use ${parts.join(", or ")}; unsupported files were skipped.`;
}

export function mediaAltFromName(name: string): string {
  const extension = extensionOf(name);
  const kind = mediaKindOf(EXTENSION_TYPES[extension] ?? null) ?? "media";
  const base = name.replace(/\\/g, "/").split("/").pop() ?? kind;
  const withoutExtension = base.replace(/\.[^.]+$/, "");
  const cleaned = withoutExtension.replace(/[[\]\r\n]/g, "").trim();
  return (cleaned || kind).slice(0, 120);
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

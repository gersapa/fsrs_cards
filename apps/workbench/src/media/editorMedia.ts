/** Helpers for picking images and inserting `media:` references. */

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

/** Remove image references for semantic-suggestion input only. */
export function stripMediaReferences(text: string): string {
  return text
    .replace(MEDIA_REFERENCE_PATTERN, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

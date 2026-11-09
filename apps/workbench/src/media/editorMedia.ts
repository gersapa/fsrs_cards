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

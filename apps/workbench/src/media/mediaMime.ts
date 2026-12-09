/** Normalize a MIME type to its essence: no parameters, trimmed, lowercase. */
export function normalizeMediaMime(
  value: string | null | undefined,
): string | null {
  if (value == null) {
    return null;
  }
  const essence = value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return essence === "" ? null : essence;
}

/** True only for the canonical SVG MIME type. */
export function isSvgMimeType(value: string | null | undefined): boolean {
  return normalizeMediaMime(value) === "image/svg+xml";
}

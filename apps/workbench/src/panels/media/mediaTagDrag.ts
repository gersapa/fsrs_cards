/** Drag payload shared by media rows/tiles and the tag selector. */

export const MEDIA_TAG_DRAG_TYPE = "application/x-fsrs-media-ids";

export function writeMediaTagDrag(
  dataTransfer: DataTransfer,
  mediaIds: readonly string[],
): void {
  dataTransfer.setData(MEDIA_TAG_DRAG_TYPE, JSON.stringify(mediaIds));
  dataTransfer.effectAllowed = "copyMove";
}

export function readMediaTagDrag(
  dataTransfer: DataTransfer,
): string[] | null {
  const raw = dataTransfer.getData(MEDIA_TAG_DRAG_TYPE);
  if (!raw) {
    return null;
  }
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) {
      return null;
    }
    return value.filter((item): item is string => typeof item === "string");
  } catch {
    return null;
  }
}

export function hasMediaTagDrag(dataTransfer: DataTransfer): boolean {
  return dataTransfer.types.includes(MEDIA_TAG_DRAG_TYPE);
}

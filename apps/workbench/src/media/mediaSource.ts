/** Parse and build the `media:<uuid>` reference used in field text. */

const MEDIA_UUID =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const MEDIA_URL_RE = new RegExp(`^media:(${MEDIA_UUID})$`, "i");

export function mediaIdFromUrl(value: string): string | null {
  const match = MEDIA_URL_RE.exec(value);
  const id = match?.[1];
  return id === undefined ? null : id.toLowerCase();
}

export function isMediaUrl(value: string): boolean {
  return mediaIdFromUrl(value) !== null;
}

export function mediaUrl(mediaId: string): string {
  return `media:${mediaId}`;
}

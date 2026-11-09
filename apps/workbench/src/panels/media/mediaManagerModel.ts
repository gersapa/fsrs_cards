import type { MediaListItemOut } from "@fsrs-cards/api-client";

export function formatMediaBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function mediaUsageLabel(count: number): string {
  if (count === 0) {
    return "Unused";
  }
  return count === 1 ? "1 note" : `${count} notes`;
}

export function deletableMediaIds(
  items: readonly MediaListItemOut[],
): string[] {
  return items
    .filter((item) => item.usage_count === 0)
    .map((item) => item.media_id);
}

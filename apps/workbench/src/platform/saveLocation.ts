import type { SaveTextFileResult } from "./types";

/** The folder part of a desktop save path, or "" when there is no separator. */
export function parentFolder(path: string): string {
  const index = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return index > 0 ? path.slice(0, index) : "";
}

/**
 * A user-facing notice for a completed text save. The browser reports a chosen
 * file name but not its folder; the desktop dialog reports the full path.
 */
export function exportedFileNotice(
  label: string,
  result: SaveTextFileResult,
): string {
  if (result.path) {
    const folder = parentFolder(result.path);
    return folder
      ? `Exported ${label} to ${folder}.`
      : `Exported ${label} as ${result.fileName}.`;
  }
  if (result.usedPicker) {
    return `Exported ${label} as ${result.fileName} to the folder you chose.`;
  }
  return `Exported ${label} as ${result.fileName} (check your browser's download location).`;
}

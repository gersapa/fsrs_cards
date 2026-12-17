/** Longest note-type name the review card header shows, ellipsis included. */
export const NOTE_TYPE_NAME_MAX = 32;

function codePoints(text: string): string[] {
  return Array.from(text);
}

/**
 * Cap a note-type name in the card kicker. The returned string is at most
 * ``max`` code points, ending in an ellipsis when the name was shortened. The
 * caller keeps the original name for the tooltip and accessible label.
 */
export function truncateNoteTypeName(
  name: string,
  max = NOTE_TYPE_NAME_MAX,
): string {
  if (max <= 0) {
    return "";
  }
  const characters = codePoints(name);
  if (characters.length <= max) {
    return name;
  }
  if (max === 1) {
    return "…";
  }
  return `${characters.slice(0, max - 1).join("").trimEnd()}…`;
}

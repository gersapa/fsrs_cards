/** Pure helpers for the Transfer panel's export scopes. */

export { safeFileBase } from "../../shell/safeFileBase";

/** Split and deduplicate a pasted note-GUID list (newlines, commas, or semicolons). */
export function noteGuidsFromList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[\s,;]+/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
}

/** Count CSV data rows, excluding the header; quoted newlines may overcount. */
export function countCsvRows(text: string): number {
  return Math.max(0, text.trimEnd().split("\n").length - 1);
}

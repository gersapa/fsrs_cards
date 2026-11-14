import type { NoteOut } from "@fsrs-cards/api-client";

import { clozeAnswer } from "../noteTypes/preview";

export interface OptionDraft {
  option_id?: string;
  text: string;
  is_correct: boolean;
}

export function exportFileBase(note: NoteOut): string {
  const first = Object.values(note.fields)[0]?.trim() ?? "";
  const base = first.replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 60);
  return base || note.guid;
}

export function defaultOptions(): OptionDraft[] {
  return [
    { text: "", is_correct: true },
    { text: "", is_correct: false },
  ];
}

export function previewText(note: NoteOut): string {
  if (note.fields.front !== undefined) {
    return note.fields.front || "(empty)";
  }
  if (note.fields.prompt !== undefined) {
    return note.fields.prompt || "(no prompt)";
  }
  const first = Object.values(note.fields).find((value) => value.trim());
  return first ? clozeAnswer(first) : "(empty)";
}

export function sameFields(
  left: Record<string, string>,
  right: Record<string, string>,
): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if ((left[key] ?? "") !== (right[key] ?? "")) {
      return false;
    }
  }
  return true;
}

export function sameOptions(
  draft: OptionDraft[],
  saved: NoteOut["options"],
): boolean {
  return (
    draft.length === saved.length &&
    draft.every((option, index) => {
      const other = saved[index];
      return (
        other !== undefined &&
        option.text === other.text &&
        option.is_correct === other.is_correct
      );
    })
  );
}

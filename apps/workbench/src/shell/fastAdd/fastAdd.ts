import type {
  DeckOut,
  NoteCreate,
  NoteTypeOut,
  NoteTypeFieldOut,
} from "@fsrs-cards/api-client";

/** A question/answer draft held by the Fast Add dialog. */
export interface FastAddDraft {
  question: string;
  answer: string;
  tagsText: string;
  deckId: string;
}

export interface FastAddValidation {
  field: "question" | "answer" | "deck" | "tags";
  message: string;
}

export const MAX_TAG_LENGTH = 64;

export function orderedFields(type: NoteTypeOut): NoteTypeFieldOut[] {
  return [...type.fields].sort((left, right) => left.ordinal - right.ordinal);
}

/**
 * Fast Add targets a plain question/answer type. It must not branch on the
 * note-type key, and it deliberately skips cloze and multiple-choice types
 * whose fields are not a question and an answer.
 */
export function isFastAddCompatible(type: NoteTypeOut): boolean {
  const fields = orderedFields(type);
  return type.kind === "basic" && fields.length >= 1 && fields.length <= 2;
}

export function resolveFastAddType(
  types: readonly NoteTypeOut[],
): NoteTypeOut | null {
  return types.find(isFastAddCompatible) ?? null;
}

export function questionField(
  type: NoteTypeOut,
): NoteTypeFieldOut | undefined {
  return orderedFields(type)[0];
}

export function answerField(type: NoteTypeOut): NoteTypeFieldOut | undefined {
  return orderedFields(type)[1];
}

/** `choice_1` → `Choice 1`, `add_reverse` → `Add Reverse`. */
export function humanizeFieldName(name: string): string {
  return name
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function buildFastAddFields(
  type: NoteTypeOut,
  question: string,
  answer: string,
): Record<string, string> {
  const fields: Record<string, string> = {};
  const first = questionField(type);
  const second = answerField(type);
  if (first) {
    fields[first.name] = question;
  }
  if (second) {
    fields[second.name] = answer;
  }
  return fields;
}

/** Split comma-separated tags, trim, drop empties, and dedupe by lowercase. */
export function parseFastAddTags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of text.split(",")) {
    const name = raw.trim();
    if (!name) {
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    tags.push(name);
  }
  return tags;
}

export function mergeFastAddTags(
  typedText: string,
  suggested: readonly string[],
  removed: ReadonlySet<string>,
  includeSuggested: boolean,
): string[] {
  const tags = parseFastAddTags(typedText);
  if (includeSuggested) {
    for (const name of suggested) {
      const key = name.trim().toLowerCase();
      if (!key || removed.has(key)) {
        continue;
      }
      if (!tags.some((tag) => tag.toLowerCase() === key)) {
        tags.push(name);
      }
    }
  }
  return tags;
}

export function resolveFastAddDeckId(
  decks: readonly DeckOut[],
  candidates: {
    contextDeckId?: string | null;
    lastUsedDeckId?: string | null;
  },
): string {
  const ids = new Set(decks.map((deck) => deck.deck_id));
  for (const candidate of [candidates.contextDeckId, candidates.lastUsedDeckId]) {
    if (candidate && ids.has(candidate)) {
      return candidate;
    }
  }
  const rootDefault = decks.find(
    (deck) => deck.parent_id === null && deck.name.trim().toLowerCase() === "default",
  );
  return rootDefault?.deck_id ?? decks[0]?.deck_id ?? "";
}

export function validateFastAddDraft(
  type: NoteTypeOut,
  draft: FastAddDraft,
  hasDeck: boolean,
): FastAddValidation | null {
  const first = questionField(type);
  if (!draft.question.trim()) {
    return {
      field: "question",
      message: `${first ? humanizeFieldName(first.name) : "Question"} is required.`,
    };
  }
  if (!hasDeck || !draft.deckId) {
    return { field: "deck", message: "Choose a deck before saving." };
  }
  for (const tag of parseFastAddTags(draft.tagsText)) {
    if (tag.length > MAX_TAG_LENGTH) {
      return {
        field: "tags",
        message: `Tags must be at most ${MAX_TAG_LENGTH} characters.`,
      };
    }
  }
  return null;
}

export function buildFastAddPayload(
  type: NoteTypeOut,
  draft: FastAddDraft,
  tags: readonly string[],
): NoteCreate {
  return {
    note_type: type.key,
    deck_id: draft.deckId,
    fields: buildFastAddFields(type, draft.question, draft.answer),
    options: [],
    tags: [...tags],
    priority: 3,
  };
}

export type FastAddKeyAction = "save" | "save-close" | "close" | "ignore";

export interface FastAddKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  altGraph?: boolean;
}

/**
 * Map a keydown to the dialog action. Ctrl/Cmd+Enter saves and stays open,
 * Shift adds close, Escape closes, and composing/repeated strokes are ignored.
 */
export function fastAddKeyAction(event: FastAddKeyEvent): FastAddKeyAction {
  if (event.repeat || event.isComposing || event.keyCode === 229 || event.altGraph) {
    return "ignore";
  }
  if (event.key === "Escape") {
    return "close";
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    return event.shiftKey ? "save-close" : "save";
  }
  return "ignore";
}

export function isEmptyFastAddDraft(draft: FastAddDraft): boolean {
  return (
    !draft.question.trim() &&
    !draft.answer.trim() &&
    !draft.tagsText.trim()
  );
}

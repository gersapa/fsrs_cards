import type { NoteTypeOut } from "@fsrs-cards/api-client";

/** Preview helpers shared by the Notes editor and the Note Types panel. */

export const CLOZE_PATTERN = /\{\{c(\d+)::([\s\S]+?)\}\}/g;
export const FIELD_TOKEN = /\{\{(\w+)\}\}/g;

export interface TemplateDraft {
  originalKey: string | null;
  key: string | null;
  name: string;
  question: string;
  answer: string;
  requiresField: string;
  answerMode: boolean;
  kind: string;
  css: string;
}

export interface PreviewCard {
  key: string;
  label: string;
  templateKey: string;
  ordinal: number;
}

export interface PreviewContent {
  question: string;
  answer: string;
  options: string[];
  correct: string[];
}

const FIELD_DESCRIPTIONS: Record<string, string> = {
  front: "Question or prompt; also the answer on a reverse card.",
  back: "Answer shown on the back of the card.",
  add_reverse: "Fill this in to also create the reverse card.",
  text: "Text with {{c1::cloze}} deletions; each ordinal generates a card.",
  prompt: "Question or prompt; the options are authored below.",
};

export function fieldDescription(fieldName: string): string {
  return (
    FIELD_DESCRIPTIONS[fieldName] ??
    "Text field used by the note type's templates."
  );
}

export function clozeFieldNameOf(noteType: NoteTypeOut | undefined): string {
  const template = noteType?.templates.find(
    (entry) => entry.render.kind === "cloze",
  );
  return String(template?.render.field ?? "text");
}

export function clozeOrdinals(text: string): number[] {
  const ordinals = new Set<number>();
  for (const match of text.matchAll(CLOZE_PATTERN)) {
    ordinals.add(Number(match[1]));
  }
  return [...ordinals].sort((left, right) => left - right);
}

export function clozeQuestion(text: string, ordinal: number): string {
  return text.replace(CLOZE_PATTERN, (match, rawOrdinal, content) =>
    Number(rawOrdinal) === ordinal ? "[...]" : content,
  );
}

export function clozeAnswer(text: string): string {
  return text.replace(CLOZE_PATTERN, (_match, _ordinal, content) => content);
}

function renderFields(
  template: Record<string, unknown>,
  fields: Record<string, string>,
): { question: string; answer: string } {
  const render = (value: unknown) =>
    String(value ?? "").replace(FIELD_TOKEN, (_match, name: string) => fields[name] ?? "");
  return {
    question: render(template.question),
    answer: render(template.answer),
  };
}

export function templateDraftRender(
  draft: TemplateDraft,
  clozeField: string,
): Record<string, unknown> {
  if (draft.kind === "cloze") {
    return { kind: "cloze", field: clozeField, css: draft.css };
  }
  const render: Record<string, unknown> = {
    kind: draft.kind,
    question: draft.question,
    answer: draft.answer,
    css: draft.css,
  };
  if (draft.requiresField) {
    render.requires_field = draft.requiresField;
  }
  if (draft.answerMode) {
    render.answer_mode = "typed";
  }
  return render;
}

export function previewCards(
  noteType: NoteTypeOut | undefined,
  fields: Record<string, string>,
): PreviewCard[] {
  if (!noteType) {
    return [];
  }
  if (noteType.kind === "cloze") {
    return clozeOrdinals(fields[clozeFieldNameOf(noteType)] ?? "").map(
      (ordinal) => ({
        key: `cloze-${ordinal}`,
        label: `Cloze ${ordinal}`,
        templateKey: "cloze",
        ordinal,
      }),
    );
  }
  // Mirror card generation: a template with `requires_field` yields no card
  // while that field is blank, so the preview must not claim one either.
  return noteType.templates
    .filter((template) => {
      const requires = template.render.requires_field;
      return (
        typeof requires !== "string" || (fields[requires] ?? "").trim() !== ""
      );
    })
    .map((template) => ({
      key: `${template.key}-${template.ordinal}`,
      label: template.name,
      templateKey: template.key,
      ordinal: template.ordinal,
    }));
}

export function renderPreview(
  noteType: NoteTypeOut | undefined,
  card: PreviewCard | undefined,
  fields: Record<string, string>,
  options: Array<{ text: string; is_correct: boolean }>,
): PreviewContent {
  if (!noteType || !card) {
    return { question: "", answer: "", options: [], correct: [] };
  }
  if (noteType.kind === "cloze") {
    const text = fields[clozeFieldNameOf(noteType)] ?? "";
    return {
      question: clozeQuestion(text, card.ordinal),
      answer: clozeAnswer(text),
      options: [],
      correct: [],
    };
  }
  const template =
    noteType.templates.find((entry) => entry.key === card.templateKey) ??
    noteType.templates[0];
  const rendered = template
    ? renderFields(template.render, fields)
    : { question: "", answer: "" };
  const correct = options
    .filter((option) => option.is_correct)
    .map((option) => option.text);
  return {
    question: rendered.question || fields.prompt || "",
    answer:
      noteType.kind === "multiple_choice"
        ? correct.join(" / ") || rendered.answer
        : rendered.answer,
    options:
      noteType.kind === "multiple_choice"
        ? options.map((option) => option.text).filter(Boolean)
        : [],
    correct: noteType.kind === "multiple_choice" ? correct : [],
  };
}

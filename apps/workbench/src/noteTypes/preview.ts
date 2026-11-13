import type { NoteTypeOut } from "@fsrs-cards/api-client";

import {
  CHOICES_TOKEN,
  CORRECT_ANSWERS_TOKEN,
  type CardSegment,
  type ChoiceRow,
  VIRTUAL_TOKENS,
  answerKeySeparator,
  correctAnswerLetters,
  formatAnswerKey,
  formatCorrectAnswers,
  hasChoicesSegment,
  renderTemplateSegments,
  segmentsText,
} from "./cardSegments";
import { scopedCss } from "./scopedCss";
import {
  parseTemplate,
  renderTemplateRuns,
  walkNodes,
} from "./templateLanguage";
import {
  occlusionCardGroups,
  occlusionSpecOf,
  occlusionViewFromFields,
  parseOcclusion,
  type OcclusionView,
} from "./occlusion";

/** Preview helpers shared by the Notes editor and the Note Types panel. */

export const CLOZE_PATTERN = /\{\{c(\d+)::([\s\S]+?)(?:::([\s\S]+?))?\}\}/g;
export const FIELD_TOKEN = /\{\{([^{}]+?)\}\}/g;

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
  /** Cloze field whose text the answer appends below the revealed cloze. */
  extraField?: string;
  /** Image Occlusion structural field bindings preserved for previews. */
  occlusionField?: string;
  imageField?: string;
  headerField?: string;
  /** Preserved field-based Multiple Choice marker for draft previews. */
  choiceFields?: string[];
  correctField?: string;
}

export interface PreviewCard {
  key: string;
  label: string;
  templateKey: string;
  ordinal: number;
}

/**
 * The saved card a preview card represents.
 *
 * Non-cloze definitions always store ordinal 0, while the preview carries the
 * template's ordinal (Forward 0, Reverse 1, ...). A template key is unique, so
 * it is the reliable match there. Cloze definitions share the template key and
 * are distinguished by their cloze ordinal.
 */
export function matchSavedCard<T extends { template: string; ordinal: number }>(
  cards: readonly T[],
  preview: Pick<PreviewCard, "templateKey" | "ordinal">,
): T | null {
  const matches = cards.filter((card) => card.template === preview.templateKey);
  if (matches.length <= 1) {
    return matches[0] ?? null;
  }
  return matches.find((card) => card.ordinal === preview.ordinal) ?? null;
}

/** The preview index for a saved card, or -1 when no preview matches it. */
export function previewIndexForSavedCard(
  previews: readonly PreviewCard[],
  saved: { template: string; ordinal: number },
): number {
  const matches = previews.filter(
    (card) => card.templateKey === saved.template,
  );
  if (matches.length <= 1) {
    return matches[0] ? previews.indexOf(matches[0]) : -1;
  }
  const exact = matches.find((card) => card.ordinal === saved.ordinal);
  return exact ? previews.indexOf(exact) : -1;
}

export interface ChoiceFieldSpec {
  fields: string[];
  correctField: string;
}

export const MAX_CHOICES = 12;
export const CHOICE_NAME_PATTERN = /^choice_(1[0-2]|[1-9])$/;

/** The choice number in a `choice_n` field name, or null. */
export function choiceNumber(name: string): number | null {
  const match = CHOICE_NAME_PATTERN.exec(name);
  return match ? Number(match[1]) : null;
}

/** The authoring letter for a choice number (choice_1 = a … choice_12 = l). */
export function choiceLetterForNumber(number: number): string {
  return String.fromCharCode(96 + number);
}

/**
 * The field-based Multiple Choice spec: choices come from `choice_1`…`choice_12`
 * field names; the template supplies the correct-answer field.
 */
export function choiceSpecOf(
  noteType: NoteTypeOut | undefined,
): ChoiceFieldSpec | null {
  if (!noteType || noteType.kind !== "multiple_choice") {
    return null;
  }
  const defined = new Set(noteType.fields.map((field) => field.name));
  const fields = noteType.fields
    .map((field) => field.name)
    .filter((name) => choiceNumber(name) !== null)
    .sort((left, right) => (choiceNumber(left) ?? 0) - (choiceNumber(right) ?? 0));
  if (fields.length === 0) {
    return null;
  }
  for (const template of noteType.templates) {
    const render = template.render;
    if (render.kind !== "multiple_choice") {
      continue;
    }
    const correct = render.correct_field;
    if (typeof correct === "string" && correct && defined.has(correct)) {
      return { fields, correctField: correct };
    }
  }
  return null;
}

export function choiceLetters(value: string): string[] {
  const letters = value.toLowerCase().match(/[a-l]/g) ?? [];
  return [...new Set(letters)].sort();
}

/** Display-position letter for a shuffled row (0 = a). */
export function choiceLetterAt(slot: number): string {
  return String.fromCharCode(97 + slot);
}

/** Strip an optional `a.`/`b)` authoring prefix from a choice value. */
export function stripChoicePrefix(value: string, number: number): string {
  const match = /^\s*([a-lA-L])\s*[.)]\s*([\s\S]*)$/.exec(value);
  const letter = match?.[1];
  if (!letter || letter.toLowerCase() !== choiceLetterForNumber(number)) {
    return value.trim();
  }
  return (match?.[2] ?? "").trim();
}

export function choiceOptionsFromFields(
  noteType: NoteTypeOut | undefined,
  fields: Record<string, string>,
): Array<{ text: string; is_correct: boolean }> {
  const spec = choiceSpecOf(noteType);
  if (!spec) {
    return [];
  }
  const letters = choiceLetters(fields[spec.correctField] ?? "");
  return spec.fields.flatMap((name) => {
    const number = choiceNumber(name);
    if (number === null) {
      return [];
    }
    const text = stripChoicePrefix(fields[name] ?? "", number);
    if (!text) {
      return [];
    }
    return [
      {
        text,
        is_correct: letters.includes(choiceLetterForNumber(number)),
      },
    ];
  });
}

export interface PreviewContent {
  question: string;
  answer: string;
  options: string[];
  correct: string[];
  front: CardSegment[];
  back: CardSegment[];
  choices: ChoiceRow[];
  correctAnswersText: string;
  freeRecall: boolean;
  /** Structured Image Occlusion payload, when the card is one. */
  occlusion?: OcclusionView | null;
}

const FIELD_DESCRIPTIONS: Record<string, string> = {
  front: "Question or prompt; also the answer on a reverse card.",
  back: "Answer shown on the back of the card.",
  add_reverse: "Fill this in to also create the reverse card.",
  text: "Text with {{c1::cloze}} deletions; each ordinal generates a card.",
  back_extra: "Extra text shown below the revealed cloze on the answer.",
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
  return text.replace(
    CLOZE_PATTERN,
    (_match, rawOrdinal, content, hint) =>
      Number(rawOrdinal) === ordinal
        ? hint
          ? `[${hint}]`
          : "[...]"
        : content,
  );
}

export function clozeAnswer(text: string): string {
  return text.replace(CLOZE_PATTERN, (_match, _ordinal, content) => content);
}

export function templateDraftRender(
  draft: TemplateDraft,
  clozeField: string,
): Record<string, unknown> {
  if (draft.kind === "image_occlusion") {
    return {
      kind: "image_occlusion",
      field: draft.occlusionField ?? "occlusion",
      image_field: draft.imageField ?? "image",
      header_field: draft.headerField ?? "header",
      extra_field: draft.extraField ?? "back_extra",
      css: draft.css,
    };
  }
  if (draft.kind === "cloze") {
    const render: Record<string, unknown> = {
      kind: "cloze",
      field: clozeField,
      css: draft.css,
    };
    if (draft.extraField) {
      render.extra_field = draft.extraField;
    }
    return render;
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
  if (draft.kind === "multiple_choice") {
    if (draft.choiceFields?.length) {
      render.choice_fields = [...draft.choiceFields];
    }
    if (draft.correctField) {
      render.correct_field = draft.correctField;
    }
  }
  return render;
}

/**
 * Authored-order choice rows: blanks are skipped and display labels are
 * contiguous (a), b), …) regardless of the numeric choice slot.
 */
export function authoredChoiceRows(
  noteType: NoteTypeOut | undefined,
  fields: Record<string, string>,
): ChoiceRow[] {
  const spec = choiceSpecOf(noteType);
  if (!spec) {
    return [];
  }
  const correct = new Set(choiceLetters(fields[spec.correctField] ?? ""));
  const rows: ChoiceRow[] = [];
  spec.fields.forEach((name) => {
    const number = choiceNumber(name);
    if (number === null) {
      return;
    }
    const text = stripChoicePrefix(fields[name] ?? "", number);
    if (!text) {
      return;
    }
    rows.push({
      key: name,
      text,
      letter: `${String.fromCharCode(97 + rows.length)})`,
      isCorrect: correct.has(choiceLetterForNumber(number)),
    });
  });
  return rows;
}

export function previewCards(
  noteType: NoteTypeOut | undefined,
  fields: Record<string, string>,
): PreviewCard[] {
  if (!noteType) {
    return [];
  }
  if (noteType.kind === "image_occlusion") {
    const spec = occlusionSpecOf(noteType);
    const template = noteType.templates.find(
      (entry) => entry.render.kind === "image_occlusion",
    );
    const document = spec
      ? parseOcclusion(fields[spec.occlusionField] ?? "")
      : null;
    const groups = document ? occlusionCardGroups(document) : [];
    return groups.map((_group, ordinal) => ({
      key: `occlusion-${ordinal}`,
      label: groups.length > 1 ? `Occlusion ${ordinal + 1}` : "Occlusion",
      templateKey: template?.key ?? "occlusion",
      ordinal,
    }));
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
      if (
        typeof requires === "string" &&
        (fields[requires] ?? "").trim() === ""
      ) {
        return false;
      }
      return frontConditionalsPass(
        template,
        fields,
        previewSpecials(noteType, template.name, {}),
      );
    })
    .map((template) => ({
      key: `${template.key}-${template.ordinal}`,
      label: template.name,
      templateKey: template.key,
      ordinal: template.ordinal,
    }));
}

export const EMPTY_PREVIEW: PreviewContent = {
  question: "",
  answer: "",
  options: [],
  correct: [],
  front: [],
  back: [],
  choices: [],
  correctAnswersText: "",
  freeRecall: false,
  occlusion: null,
};

/** The row fields needed to select and render a Browser/Queue card preview. */
export interface PreviewRow {
  fields: Record<string, string>;
  template: string;
  template_ordinal: number;
}

/**
 * Render the note's card that matches a browser row's template and ordinal.
 * Falls back to the first generated card when the row's template is gone.
 */
export function previewForRow(
  noteType: NoteTypeOut | undefined,
  row: PreviewRow,
): PreviewContent | null {
  if (!noteType) {
    return null;
  }
  const cards = previewCards(noteType, row.fields);
  const selected =
    cards.find(
      (card) =>
        card.templateKey === row.template &&
        card.ordinal === row.template_ordinal,
    ) ?? cards[0];
  if (!selected) {
    return null;
  }
  return renderPreview(noteType, selected, row.fields, []);
}

/** Scoped CSS for the card template that owns a row's card type. */
export function cardCssFor(
  noteType: NoteTypeOut | undefined,
  templateKey: string,
  scopeClass: string,
): string {
  if (!noteType) {
    return "";
  }
  const template =
    noteType.templates.find((candidate) => candidate.key === templateKey) ??
    noteType.templates[0];
  const css = template?.render?.css;
  if (typeof css !== "string" || css.trim() === "") {
    return "";
  }
  try {
    return scopedCss(css, `.${scopeClass}`);
  } catch {
    return "";
  }
}

export interface PreviewContext {
  deckPath?: string;
  tags?: string[];
  cardFlag?: number;
  cardId?: string;
}

function previewSpecials(
  noteType: NoteTypeOut,
  templateName: string | undefined,
  context: PreviewContext,
): Record<string, string> {
  const deck = context.deckPath || "Deck";
  return {
    Tags: (context.tags ?? ["tag1", "tag2"]).join(" "),
    Type: noteType.name,
    Deck: deck,
    Subdeck: deck.split("::").slice(-1)[0] ?? deck,
    Card: templateName ?? "",
    CardFlag: `flag${context.cardFlag ?? 1}`,
    CardID: context.cardId ?? "0",
  };
}

function frontConditionalsPass(
  template: NonNullable<NoteTypeOut["templates"][number]>,
  fields: Record<string, string>,
  specials: Record<string, string>,
): boolean {
  const nodes = parseTemplate(String(template.render.question ?? ""));
  if (!walkNodes(nodes).some((node) => node.kind === "conditional")) {
    return true;
  }
  const runs = renderTemplateRuns(nodes, {
    fields,
    specials,
    virtualTokens: VIRTUAL_TOKENS,
  });
  return runs.some(
    (run) => run.kind !== "text" || (run.text ?? "").trim() !== "",
  );
}

function firstChoices(segments: CardSegment[]): CardSegment[] {
  let seen = false;
  return segments.filter((segment) => {
    if (segment.kind !== "choices") {
      return true;
    }
    if (seen) {
      return false;
    }
    seen = true;
    return true;
  });
}

export function renderPreview(
  noteType: NoteTypeOut | undefined,
  card: PreviewCard | undefined,
  fields: Record<string, string>,
  options: Array<{ text: string; is_correct: boolean }>,
  context: PreviewContext = {},
): PreviewContent {
  if (!noteType || !card) {
    return EMPTY_PREVIEW;
  }
  if (noteType.kind === "image_occlusion") {
    const occlusion = occlusionViewFromFields(
      noteType,
      fields,
      card.ordinal,
    );
    const header = occlusion?.header ?? "";
    const extra = occlusion?.backExtra ?? "";
    const answer = extra
      ? header
        ? `${header}<br>\n${extra}`
        : extra
      : header;
    return {
      question: header,
      answer,
      options: [],
      correct: [],
      front: [],
      back: [],
      choices: [],
      correctAnswersText: "",
      freeRecall: false,
      occlusion,
    };
  }
  if (noteType.kind === "cloze") {
    const text = fields[clozeFieldNameOf(noteType)] ?? "";
    const question = clozeQuestion(text, card.ordinal);
    const template =
      noteType.templates.find((entry) => entry.key === card.templateKey) ??
      noteType.templates.find((entry) => entry.render.kind === "cloze") ??
      noteType.templates[0];
    const rawExtra = template?.render.extra_field;
    const extraField = typeof rawExtra === "string" ? rawExtra : "";
    const extra = extraField ? (fields[extraField] ?? "").trim() : "";
    // Match the server: Anki's stock Cloze answer appends Back Extra below the
    // revealed text, and only when it has content.
    const answer = extra
      ? `${clozeAnswer(text)}<br>\n${extra}`
      : clozeAnswer(text);
    return {
      question,
      answer,
      options: [],
      correct: [],
      front: question ? [{ kind: "text", text: question }] : [],
      back: answer ? [{ kind: "text", text: answer }] : [],
      choices: [],
      correctAnswersText: "",
      freeRecall: false,
    };
  }
  const template =
    noteType.templates.find((entry) => entry.key === card.templateKey) ??
    noteType.templates[0];
  const renderedQuestion = String(template?.render.question ?? "");
  const renderedAnswer = String(template?.render.answer ?? "");
  const spec = choiceSpecOf(noteType);
  const rows: ChoiceRow[] = spec
    ? authoredChoiceRows(noteType, fields)
    : options.map((option, index) => ({
        key: `option-${index}`,
        text: option.text,
        letter: `${String.fromCharCode(97 + index)})`,
        isCorrect: option.is_correct,
      }));
  const correct = rows.filter((row) => row.isCorrect).map((row) => row.text);
  const specials = previewSpecials(noteType, template?.name, context);

  if (noteType.kind === "multiple_choice") {
    if (spec) {
      const front = renderTemplateSegments(
        renderedQuestion,
        fields,
        new Set([CHOICES_TOKEN]),
        {},
        { specials },
      );
      const freeRecall = !hasChoicesSegment(front);
      let back: CardSegment[];
      if (freeRecall) {
        let key = formatAnswerKey(rows);
        if (key) {
          key = answerKeySeparator(renderedAnswer) + key;
        }
        back = renderTemplateSegments(
          renderedAnswer,
          fields,
          VIRTUAL_TOKENS,
          {
            [CHOICES_TOKEN]: "",
            [CORRECT_ANSWERS_TOKEN]: key,
          },
          { specials, frontSide: front },
        );
      } else {
        back = renderTemplateSegments(
          renderedAnswer,
          fields,
          VIRTUAL_TOKENS,
          {},
          { specials, frontSide: front },
        );
      }
      back = firstChoices(back);
      return {
        question:
          segmentsText(front).trim() ||
          fields.front ||
          fields.prompt ||
          "",
        answer: segmentsText(back).trim(),
        options: rows.map((row) => row.text),
        correct,
        front,
        back,
        choices: rows,
        correctAnswersText: freeRecall
          ? ""
          : formatCorrectAnswers(correctAnswerLetters(rows)),
        freeRecall,
      };
    }
    const renderedFront = renderTemplateSegments(
      renderedQuestion,
      fields,
      new Set(),
      {},
      { specials },
    );
    const renderedBack = renderTemplateSegments(
      renderedAnswer,
      fields,
      new Set(),
      {},
      { specials, frontSide: renderedFront },
    );
    const question =
      segmentsText(renderedFront).trim() ||
      fields.front ||
      fields.prompt ||
      "";
    const answer =
      correct.join(" / ") || segmentsText(renderedBack).trim();
    const legacyFront: CardSegment[] = [
      ...(question ? [{ kind: "text" as const, text: question }] : []),
      { kind: "choices" },
    ];
    const legacyBack: CardSegment[] = [
      ...(answer ? [{ kind: "text" as const, text: answer }] : []),
      { kind: "choices" },
      { kind: CORRECT_ANSWERS_TOKEN, text: "" },
    ];
    return {
      question,
      answer,
      options: rows.map((row) => row.text),
      correct,
      front: legacyFront,
      back: legacyBack,
      choices: rows,
      correctAnswersText: formatCorrectAnswers(correctAnswerLetters(rows)),
      freeRecall: false,
    };
  }
  const front = renderTemplateSegments(
    renderedQuestion,
    fields,
    new Set(),
    {},
    { specials },
  );
  const back = firstChoices(
    renderTemplateSegments(
      renderedAnswer,
      fields,
      new Set(),
      {},
      { specials, frontSide: front },
    ),
  );
  const question =
    segmentsText(front).trim() || fields.front || fields.prompt || "";
  const answer = segmentsText(back).trim();
  return {
    question,
    answer,
    options: [],
    correct: [],
    front,
    back,
    choices: [],
    correctAnswersText: "",
    freeRecall: false,
  };
}

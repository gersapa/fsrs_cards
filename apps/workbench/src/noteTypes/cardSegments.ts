/** Shared card-template segment model for previews and review.

The server sends the same shape for review content; previews build it locally
from the template text and fields. Text runs are never rescanned, so a field
value containing `{{choices}}` cannot inject a marker.
*/

export const CHOICES_TOKEN = "choices";
export const CORRECT_ANSWERS_TOKEN = "correct_answers";
export const VIRTUAL_TOKENS: ReadonlySet<string> = new Set([
  CHOICES_TOKEN,
  CORRECT_ANSWERS_TOKEN,
]);

export type CardSegment =
  | { kind: "text"; text: string }
  | { kind: "choices" }
  | { kind: "correct_answers"; text: string };

export type CardTextPart =
  | { kind: "text"; text: string }
  | { kind: "correct_answers"; text: string };

/**
 * A run of text that can be rendered as one Markdown block, with any generated
 * `correct_answers` marker kept as its own inline part so its test id survives.
 */
export type CardSegmentGroup =
  | { kind: "markdown"; parts: CardTextPart[] }
  | { kind: "choices" };

export function groupSegments(
  segments: CardSegment[],
  correctAnswers = "",
): CardSegmentGroup[] {
  const groups: CardSegmentGroup[] = [];
  let parts: CardTextPart[] = [];

  const appendText = (text: string) => {
    if (!text) {
      return;
    }
    const last = parts[parts.length - 1];
    if (last?.kind === "text") {
      last.text += text;
    } else {
      parts.push({ kind: "text", text });
    }
  };

  const flush = () => {
    if (parts.length === 0) {
      return;
    }
    const meaningful = parts.filter(
      (part) => part.kind !== "text" || part.text.trim() !== "",
    );
    if (meaningful.length > 0) {
      groups.push({ kind: "markdown", parts: meaningful });
    }
    parts = [];
  };

  for (const segment of segments) {
    if (segment.kind === "text") {
      appendText(segment.text);
    } else if (segment.kind === "correct_answers") {
      parts.push({
        kind: "correct_answers",
        text: segment.text || correctAnswers,
      });
    } else {
      flush();
      groups.push({ kind: "choices" });
    }
  }
  flush();
  return groups;
}

export interface ChoiceRow {
  /** Option id in review, field name in previews. */
  key: string;
  text: string;
  /** Display label such as `a)`. */
  letter: string;
  isCorrect?: boolean | null;
  selected?: boolean;
}

const TOKEN = /\{\{([^{}]+?)\}\}/g;

export function renderTemplateSegments(
  template: string,
  fields: Record<string, string>,
  virtualTokens: ReadonlySet<string>,
  virtualText: Readonly<Record<string, string>> = {},
): CardSegment[] {
  const segments: CardSegment[] = [];
  let buffer = "";
  let position = 0;
  for (const match of template.matchAll(TOKEN)) {
    buffer += template.slice(position, match.index);
    const token = (match[1] ?? "").trim();
    if (token in virtualText) {
      buffer += virtualText[token] ?? "";
    } else if (virtualTokens.has(token)) {
      if (buffer) {
        segments.push({ kind: "text", text: buffer });
        buffer = "";
      }
      if (token === CORRECT_ANSWERS_TOKEN) {
        segments.push({ kind: CORRECT_ANSWERS_TOKEN, text: "" });
      } else {
        segments.push({ kind: CHOICES_TOKEN });
      }
    } else {
      buffer += fields[token] ?? "";
    }
    position = match.index + match[0].length;
  }
  buffer += template.slice(position);
  if (buffer) {
    segments.push({ kind: "text", text: buffer });
  }
  return segments;
}

export function segmentsText(segments: CardSegment[]): string {
  return segments
    .filter((segment): segment is { kind: "text"; text: string } =>
      segment.kind === "text",
    )
    .map((segment) => segment.text)
    .join("");
}

export function hasChoicesSegment(segments: CardSegment[]): boolean {
  return segments.some((segment) => segment.kind === "choices");
}

export function formatCorrectAnswers(letters: string[]): string {
  return letters.map((letter) => `${letter})`).join(", ");
}

export function correctAnswerLetters(rows: ChoiceRow[]): string[] {
  return rows
    .filter((row) => row.isCorrect)
    .map((row) => row.letter.replace(")", ""));
}

/** The free-recall answer key: correct rows only, in authored order. */
export function formatAnswerKey(rows: ChoiceRow[]): string {
  const correct = rows.filter((row) => row.isCorrect);
  return correct
    .map((row, index) => `${String.fromCharCode(97 + index)}) ${row.text}`)
    .join("\n");
}

/** Keep key rows below an inline label, mirroring the server renderer. */
export function answerKeySeparator(
  template: string,
  token = CORRECT_ANSWERS_TOKEN,
): string {
  for (const match of template.matchAll(TOKEN)) {
    if ((match[1] ?? "").trim() !== token) {
      continue;
    }
    const prefix = template.slice(0, match.index);
    return !prefix || prefix.endsWith("\n") ? "" : "\n";
  }
  return "";
}

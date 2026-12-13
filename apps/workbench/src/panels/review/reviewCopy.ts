import type { ReviewHistoryEntry } from "../../shell/reviewPeek";
import { htmlToText } from "../../noteTypes/templateLanguage";

export interface BuildReviewCardCopyTextInput {
  /** Card kind from `SessionCardContentOut`; multiple choice gets option rows. */
  kind: string;
  /** Rendered question HTML. */
  question: string;
  /** Rendered answer HTML; blank for multiple choice. */
  answer: string;
  /** Option texts in display order. */
  options: readonly string[];
  /** Zero-based display positions of the correct options, once answered. */
  correctOptionIndexes: readonly number[];
  /** True once the card was answered (multiple choice only). */
  answered: boolean;
  /** True when the question template renders the choice rows. */
  choicesOnFront: boolean;
}

const ANSWER_MARKER = /<hr\b[^>]*\bid\s*=\s*["']?answer["']?[^>]*>/gi;
const NON_BREAKING_SPACE = /\u00a0/g;
const TRAILING_SPACE = /[\s\u200b\ufeff]+$/u;

/** Rendered card text: HTML stripped, the answer marker turned into a break. */
function cardText(html: string): string {
  return htmlToText(html.replace(ANSWER_MARKER, "\n\n"))
    .replace(/\r\n?/g, "\n")
    .replace(NON_BREAKING_SPACE, " ")
    .trim();
}

function normalizedLine(line: string): string {
  return line.replace(/\s+/g, " ").trim().normalize("NFC");
}

/** Trim trailing spaces and collapse blank runs so template indentation is dropped. */
function cleanText(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(TRAILING_SPACE, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function optionLines(
  options: readonly string[],
  indexes: readonly number[] | null,
): string {
  return options
    .flatMap((option, index) => {
      if (indexes !== null && !indexes.includes(index)) {
        return [];
      }
      const text = cardText(option);
      return text ? [`${String.fromCharCode(97 + index)}) ${text}`] : [];
    })
    .join("\n");
}

/**
 * Remove a leading repeat of the whole front from the answer.
 *
 * The stock Basic back template repeats the front through `{{n}}`, and an
 * image-occlusion answer repeats the header. Only a complete, in-order prefix
 * is stripped; a partial match keeps the answer untouched so legitimate later
 * repeats survive.
 */
export function stripLeadingFront(front: string, answer: string): string {
  const frontLines = front.split("\n").map(normalizedLine).filter(Boolean);
  const answerText = answer.replace(/^\n+/, "");
  if (frontLines.length === 0) {
    return answerText.trimEnd();
  }
  const answerLines = answerText.split("\n");
  let cursor = 0;
  for (const expected of frontLines) {
    while (
      cursor < answerLines.length &&
      normalizedLine(answerLines[cursor] ?? "") === ""
    ) {
      cursor += 1;
    }
    if (
      cursor >= answerLines.length ||
      normalizedLine(answerLines[cursor] ?? "") !== expected
    ) {
      return answerText.trimEnd();
    }
    cursor += 1;
  }
  return answerLines.slice(cursor).join("\n").replace(/^\n+/, "").trimEnd();
}

/** The whole card as plain text: front, then the answer without its repeat. */
export function buildReviewCardCopyText(
  input: BuildReviewCardCopyTextInput,
): string {
  const question = cardText(input.question);
  if (input.kind === "multiple_choice") {
    const frontParts = [question];
    if (input.choicesOnFront) {
      const choices = optionLines(input.options, null);
      if (choices) {
        frontParts.push(choices);
      }
    }
    const correct = input.answered
      ? optionLines(input.options, input.correctOptionIndexes)
      : "";
    return cleanText([...frontParts, correct].filter(Boolean).join("\n\n"));
  }
  const answer = stripLeadingFront(question, cardText(input.answer));
  return cleanText([question, answer].filter(Boolean).join("\n\n"));
}

/**
 * The whole graded card as plain text, from the trail's rendered snapshot.
 *
 * Peeking only changes which face is visible; a copy still carries the
 * question, the answer, and any multiple-choice options. The presentation
 * snapshot is preferred because it holds the served order and correctness
 * flags; the card content is the fallback when no presentation was captured.
 */
export function buildReviewHistoryCopyText(
  entry: ReviewHistoryEntry,
): string {
  const content = entry.card.content;
  const presented =
    entry.presentation && entry.presentation.card_id === entry.card.cardId
      ? entry.presentation
      : null;
  const orderedOptions = presented
    ? [...presented.options].sort(
        (left, right) => left.display_position - right.display_position,
      )
    : [];
  const options = (presented ? orderedOptions : content.options).map(
    (option) => option.text,
  );
  const answered =
    presented?.answered_at !== null && presented?.answered_at !== undefined;
  return buildReviewCardCopyText({
    kind: content.kind,
    question: presented?.question ?? content.question,
    answer: content.answer,
    options,
    correctOptionIndexes: answered
      ? orderedOptions.flatMap((option, index) =>
          option.is_correct ? [index] : [],
        )
      : [],
    answered,
    choicesOnFront: content.front_segments.some(
      (segment) => segment.kind === "choices",
    ),
  });
}

/**
 * Synchronous clipboard copy through a hidden textarea.
 *
 * `execCommand` keeps the keydown's user activation and works in WebView2; the
 * caller falls back to `navigator.clipboard.writeText` when this returns false.
 * Focus and selection are restored so the copy leaves no visual trace.
 */
export function copyTextToClipboard(doc: Document, text: string): boolean {
  if (!text) {
    return false;
  }
  const win = doc.defaultView ?? window;
  const active =
    doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
  const selection = win.getSelection();
  const ranges: Range[] = [];
  if (selection) {
    for (let index = 0; index < selection.rangeCount; index += 1) {
      ranges.push(selection.getRangeAt(index).cloneRange());
    }
  }
  const textarea = doc.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.tabIndex = -1;
  textarea.style.position = "fixed";
  textarea.style.top = "-1000px";
  textarea.style.left = "-1000px";
  textarea.style.opacity = "0";
  doc.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = doc.execCommand("copy");
  } catch {
    copied = false;
  }
  textarea.remove();
  if (selection) {
    selection.removeAllRanges();
    for (const range of ranges) {
      selection.addRange(range);
    }
  }
  active?.focus({ preventScroll: true });
  return copied;
}

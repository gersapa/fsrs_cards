/**
 * Read-only card body for Quick Find.
 *
 * The docked Quick Search preview and the reviewer's live card render the same
 * segments; this surface keeps correctness hidden on the front, never records a
 * presentation, and grades nothing. Recognition multiple choice can be made
 * interactive for the grade view.
 */

import type {
  NoteOut,
  PresentationOut,
  SessionCardContentOut,
} from "@fsrs-cards/api-client";
import { useId, useMemo } from "react";

import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import {
  correctAnswerLetters,
  formatCorrectAnswers,
  type ChoiceRow,
} from "../../noteTypes/cardSegments";
import { OcclusionCard } from "../../noteTypes/OcclusionCard";
import { occlusionViewFromContent } from "../../noteTypes/occlusion";
import { scopedCardCss } from "../../noteTypes/defaultCardCss";
import { TemplateSegments } from "../../noteTypes/TemplateSegments";

export interface QuickFindCardProps {
  content: SessionCardContentOut;
  note: NoteOut | null;
  side: "front" | "back";
  /** A shuffled, served presentation for recognition grading. */
  presentation?: PresentationOut | null;
  selectedOptionIds?: readonly string[];
  onSelectionChange?: (ids: string[]) => void;
  interactive?: boolean;
  disabled?: boolean;
}

export function quickFindChoiceRows(
  content: SessionCardContentOut,
  note: NoteOut | null,
  options: {
    side: "front" | "back";
    presentation?: PresentationOut | null;
    selectedOptionIds?: readonly string[];
  },
): ChoiceRow[] {
  const selected = new Set(options.selectedOptionIds ?? []);
  if (options.presentation) {
    const answered =
      options.presentation.answered_at !== null &&
      options.presentation.answered_at !== undefined;
    return [...options.presentation.options]
      .sort((left, right) => left.display_position - right.display_position)
      .map((option, index) => ({
        key: option.option_id,
        text: option.text,
        letter: `${String.fromCharCode(97 + index)})`,
        isCorrect:
          options.side === "back" && answered ? option.is_correct : null,
        selected: option.selected || selected.has(option.option_id),
      }));
  }
  const correctness = new Map(
    (note?.options ?? []).map((option) => [
      option.option_id,
      option.is_correct,
    ]),
  );
  return content.options.map((option, index) => ({
    key: option.option_id,
    text: option.text,
    letter: `${String.fromCharCode(97 + index)})`,
    isCorrect:
      options.side === "back"
        ? (correctness.get(option.option_id) ?? option.is_correct ?? null)
        : null,
    selected: selected.has(option.option_id),
  }));
}

export function QuickFindCard({
  content,
  note,
  side,
  presentation = null,
  selectedOptionIds = [],
  onSelectionChange,
  interactive = false,
  disabled = false,
}: QuickFindCardProps) {
  const rawId = useId().replace(/:/g, "");
  const scopeClass = `quick-find-card-${rawId}`;
  const revealed = side === "back";
  const occlusion = useMemo(
    () => occlusionViewFromContent(content.occlusion),
    [content.occlusion],
  );
  const isMultipleChoice = content.kind === "multiple_choice";
  const mcFreeRecall =
    isMultipleChoice &&
    !content.front_segments.some((segment) => segment.kind === "choices");
  const multiSelect =
    isMultipleChoice && content.multiple_correct_answers;
  const choiceRows = useMemo(
    () =>
      quickFindChoiceRows(content, note, {
        side,
        presentation,
        selectedOptionIds,
      }),
    [content, note, presentation, selectedOptionIds, side],
  );
  const correctAnswersText = useMemo(() => {
    if (!isMultipleChoice || side !== "back") {
      return "";
    }
    return formatCorrectAnswers(correctAnswerLetters(choiceRows));
  }, [choiceRows, isMultipleChoice, side]);
  const cardCss = useMemo(
    () => scopedCardCss(content.css ?? "", content.kind, scopeClass),
    [content.css, content.kind, scopeClass],
  );
  const frontSegments = content.front_segments ?? [];
  const answerSegments = content.answer_segments ?? [];

  let body;
  if (occlusion) {
    body = (
      <OcclusionCard
        content={occlusion}
        revealed={revealed}
        controls={false}
      />
    );
  } else if (isMultipleChoice) {
    if (!revealed) {
      body = (
        <TemplateSegments
          segments={frontSegments}
          choices={choiceRows}
          mode={interactive ? "select" : "static"}
          selection={multiSelect ? "multiple" : "single"}
          selectedKeys={[...selectedOptionIds]}
          onSelectionChange={
            interactive && onSelectionChange ? onSelectionChange : undefined
          }
          disabled={!interactive || disabled}
        />
      );
    } else {
      body = (
        <TemplateSegments
          segments={answerSegments}
          choices={choiceRows}
          mode="result"
          selectedKeys={[...selectedOptionIds]}
          correctAnswers={correctAnswersText}
        />
      );
    }
  } else if (!revealed) {
    body =
      frontSegments.length > 0 ? (
        <TemplateSegments
          segments={frontSegments}
          mode="static"
          fieldFrame="question"
        />
      ) : (
        <CardMarkdown content={content.question} />
      );
  } else if (mcFreeRecall) {
    body = null;
  } else {
    body =
      answerSegments.length > 0 ? (
        <TemplateSegments
          segments={answerSegments}
          mode="static"
          revealed
          fieldFrame="answer"
        />
      ) : (
        <CardMarkdown content={content.answer} />
      );
  }

  return (
    <div
      className={`${scopeClass} card quick-find-card`}
      data-card-side={side}
    >
      {cardCss ? <style>{cardCss}</style> : null}
      <p className="quick-find-card-kicker">
        {content.note_type_name} · {content.template_name}
      </p>
      {body}
    </div>
  );
}

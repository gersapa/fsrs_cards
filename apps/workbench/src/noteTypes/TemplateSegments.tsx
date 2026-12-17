import { useId, useMemo, useState } from "react";

import { CardMarkdown } from "./CardMarkdown";
import type { CardMarkdownFormatting } from "./inlineFormatSelection";
import {
  groupSegments,
  type CardSegment,
  type CardSegmentGroup,
  type CardTextPart,
  type ChoiceRow,
} from "./cardSegments";
import { NOTE_FIELD_LABELS, type NoteFieldRole } from "./noteFields";
import styles from "./TemplateSegments.module.css";

export interface TemplateSegmentsProps {
  segments: CardSegment[];
  choices?: ChoiceRow[];
  mode: "select" | "result" | "static";
  selection?: "single" | "multiple";
  selectedKeys?: string[];
  onSelectionChange?: (keys: string[]) => void;
  disabled?: boolean;
  /** Text for a `correct_answers` marker; review computes it after reveal. */
  correctAnswers?: string;
  /** Normal-mode review before the presentation arrives. */
  pending?: boolean;
  className?: string;
  /** Inline typed-answer values, keyed by `${modifiers}|${expected}`. */
  typedValues?: Record<string, string>;
  onTypedChange?: (key: string, value: string) => void;
  onTypedEnter?: () => void;
  /** Reveal typed-answer results after the back is shown. */
  revealed?: boolean;
  typedCorrect?: (key: string) => boolean | null;
  /** Review back side only: block images get the inline zoom affordance. */
  zoomableImages?: boolean;
  /** Inline formatting toolbar for note-field text parts. */
  formatting?: CardMarkdownFormatting;
  /**
   * Field framing for template cards. `"question"` labels the prompt field;
   * `"answer"` splits an answer side at `<hr id=answer>` into a plain question
   * field and an answer-only rail, leaving note fields outside the rail.
   */
  fieldFrame?: "question" | "answer";
}

const ANSWER_SEPARATOR = /<hr\b[^>]*\bid\s*=\s*["']?answer["']?[^>]*>/i;

interface FramedGroups {
  question: CardSegmentGroup[];
  answer: CardSegmentGroup[];
  rest: CardSegmentGroup[];
}

function hasContent(parts: CardTextPart[]): boolean {
  return parts.some(
    (part) => part.kind !== "text" || part.text.trim() !== "",
  );
}

/** Split one markdown group at the template's answer separator. */
function splitMarkdownAtAnswer(
  group: CardSegmentGroup,
): FramedGroups | null {
  if (group.kind !== "markdown") {
    return null;
  }
  const questionParts: CardTextPart[] = [];
  const answerParts: CardTextPart[] = [];
  let found = false;
  for (const part of group.parts) {
    if (found) {
      answerParts.push(part);
      continue;
    }
    if (part.kind !== "text") {
      questionParts.push(part);
      continue;
    }
    const match = ANSWER_SEPARATOR.exec(part.text);
    if (!match) {
      questionParts.push(part);
      continue;
    }
    found = true;
    const before = part.text.slice(0, match.index).replace(/\s+$/, "");
    const after = part.text
      .slice(match.index + match[0].length)
      .replace(/^\s+/, "");
    if (before) {
      questionParts.push({ kind: "text", text: before });
    }
    if (after) {
      answerParts.push({ kind: "text", text: after });
    }
  }
  if (!found) {
    return null;
  }
  return {
    question: hasContent(questionParts)
      ? [{ kind: "markdown", parts: questionParts }]
      : [],
    answer: hasContent(answerParts)
      ? [{ kind: "markdown", parts: answerParts }]
      : [],
    rest: [],
  };
}

/**
 * Separate an answer-side group list into the repeated question, the answer
 * content, and the trailing notes. Without an explicit separator, non-note
 * content is framed as the answer so the rail still marks the back text.
 */
function splitAnswerGroups(groups: CardSegmentGroup[]): FramedGroups {
  const question: CardSegmentGroup[] = [];
  const answer: CardSegmentGroup[] = [];
  const rest: CardSegmentGroup[] = [];
  let separated = false;
  let inAnswer = false;
  let inRest = false;

  for (const group of groups) {
    if (group.kind === "user_note" || group.kind === "ai_note") {
      inRest = true;
      rest.push(group);
      continue;
    }
    if (!separated && !inAnswer && !inRest && group.kind === "markdown") {
      const split = splitMarkdownAtAnswer(group);
      if (split) {
        separated = true;
        inAnswer = true;
        question.push(...split.question);
        answer.push(...split.answer);
        continue;
      }
    }
    if (inRest) {
      rest.push(group);
    } else if (inAnswer) {
      answer.push(group);
    } else {
      question.push(group);
    }
  }

  if (separated) {
    return { question, answer, rest };
  }
  const back: CardSegmentGroup[] = [];
  const notes: CardSegmentGroup[] = [];
  let seenNote = false;
  for (const group of groups) {
    if (group.kind === "user_note" || group.kind === "ai_note") {
      seenNote = true;
    }
    (seenNote ? notes : back).push(group);
  }
  return { question: [], answer: back, rest: notes };
}

export function typeSegmentKey(modifiers: string[], expected: string): string {
  return `${modifiers.join(",")}|${expected}`;
}

/**
 * A user-note or AI-note field rendered as its own labelled block.
 *
 * The role is decided by the field name at render time; the stable
 * `fsrs-note--*` classes let a card type's scoped CSS adjust the block without
 * depending on hashed module names.
 */
function NoteGroup({
  role,
  text,
  zoomableImages = false,
  formatting,
}: {
  role: NoteFieldRole;
  text: string;
  zoomableImages?: boolean;
  formatting?: CardMarkdownFormatting;
}) {
  if (!text.trim()) {
    return null;
  }
  return (
    <section
      className={[
        styles.note,
        role === "user" ? styles.noteUser : styles.noteAi,
        `fsrs-note fsrs-note--${role}`,
      ].join(" ")}
      data-segment-kind={role === "user" ? "user_note" : "ai_note"}
      data-note-role={role}
    >
      <div
        className={[styles.noteHeading, "fsrs-note-heading"].join(" ")}
        role="heading"
        aria-level={3}
      >
        <span
          className={[styles.noteDot, "fsrs-note-dot"].join(" ")}
          aria-hidden="true"
        />
        {NOTE_FIELD_LABELS[role]}
      </div>
      <div className={[styles.noteBody, "fsrs-note-body"].join(" ")}>
        <CardMarkdown
          content={text}
          zoomableImages={zoomableImages}
          formatting={formatting}
        />
      </div>
    </section>
  );
}

function HintGroup({
  text,
  zoomableImages = false,
  formatting,
}: {
  text: string;
  zoomableImages?: boolean;
  formatting?: CardMarkdownFormatting;
}) {
  const [open, setOpen] = useState(false);
  if (!text) {
    return null;
  }
  return (
    <div className={[styles.hint, "fsrs-hint"].join(" ")}>
      <button
        className={[styles.hintToggle, "fsrs-hint-toggle"].join(" ")}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? "Hide hint" : "Show hint"}
      </button>
      {open ? (
        <div
          className={[styles.hintText, "fsrs-hint-text"].join(" ")}
          data-testid="card-hint"
        >
          <CardMarkdown
            content={text}
            zoomableImages={zoomableImages}
            formatting={formatting}
          />
        </div>
      ) : null}
    </div>
  );
}

function TypeGroup({
  text,
  modifiers,
  value = "",
  onChange,
  onEnter,
  revealed = false,
  correct,
}: {
  text: string;
  modifiers: string[];
  value?: string;
  onChange?: (key: string, value: string) => void;
  onEnter?: () => void;
  revealed?: boolean;
  correct?: boolean | null;
}) {
  const key = typeSegmentKey(modifiers, text);
  const resultClass =
    correct === true
      ? styles.typeGood
      : correct === false
        ? styles.typeBad
        : undefined;
  return (
    <div
      className={[
        styles.typedAnswer,
        "fsrs-typed",
        resultClass ?? "",
        correct === true
          ? "fsrs-typed--good"
          : correct === false
            ? "fsrs-typed--bad"
            : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <input
        className={[styles.typedInput, "fsrs-typed-input"].join(" ")}
        aria-label="Type the answer"
        value={value}
        readOnly={!onChange}
        disabled={!onChange}
        onChange={(event) => onChange?.(key, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && onChange) {
            event.preventDefault();
            onEnter?.();
          }
        }}
      />
      {revealed ? (
        <span
          className={[styles.typeExpected, "fsrs-typed-expected"].join(" ")}
          data-testid="typed-expected"
        >
          {text}
        </span>
      ) : null}
    </div>
  );
}

function rowClass(
  row: ChoiceRow,
  mode: "result" | "static",
  selected: boolean,
): string {
  if (row.isCorrect === true) {
    return styles.choiceCorrect ?? "";
  }
  if (mode === "static" && row.isCorrect === undefined) {
    return styles.choice ?? "";
  }
  if (selected) {
    return styles.choiceWrong ?? "";
  }
  return styles.choiceMuted ?? "";
}

/** Stable global modifier matching the hashed class `rowClass` picks. */
function resultChoiceModifier(
  row: ChoiceRow,
  mode: "result" | "static",
  selected: boolean,
): string {
  const className = rowClass(row, mode, selected);
  if (className === styles.choiceCorrect) {
    return "fsrs-choice--correct";
  }
  if (className === styles.choiceWrong) {
    return "fsrs-choice--wrong";
  }
  if (className === styles.choiceMuted) {
    return "fsrs-choice--muted";
  }
  return "";
}

export function TemplateSegments({
  segments,
  choices = [],
  mode,
  selection = "single",
  selectedKeys = [],
  onSelectionChange,
  disabled = false,
  correctAnswers = "",
  pending = false,
  className,
  typedValues = {},
  onTypedChange,
  onTypedEnter,
  revealed = false,
  typedCorrect,
  zoomableImages = false,
  formatting,
  fieldFrame,
}: TemplateSegmentsProps) {
  const groupName = useId();
  const selected = new Set(selectedKeys);
  const groups = useMemo(
    () => groupSegments(segments, correctAnswers),
    [correctAnswers, segments],
  );
  const framed = useMemo(
    () => (fieldFrame === "answer" ? splitAnswerGroups(groups) : null),
    [fieldFrame, groups],
  );

  function choose(key: string) {
    if (!onSelectionChange || disabled) {
      return;
    }
    if (selection === "multiple") {
      const next = new Set(selected);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      onSelectionChange([...next]);
      return;
    }
    onSelectionChange([key]);
  }

  const renderGroups = (list: CardSegmentGroup[]) =>
    list.map((group, index) => {
        if (group.kind === "markdown") {
          return (
            <div
              key={index}
              className={[styles.text, "fsrs-text"].join(" ")}
              data-segment-kind="text"
            >
              {group.parts.map((part, partIndex) => {
                if (part.kind === "correct_answers") {
                  return (
                    <span
                      key={partIndex}
                      className={[
                        styles.correctAnswers,
                        "fsrs-correct-answers",
                      ].join(" ")}
                      data-testid="correct-answers"
                    >
                      {part.text}
                    </span>
                  );
                }
                const inline =
                  group.parts[partIndex + 1]?.kind === "correct_answers";
                // Markdown trims trailing spaces; keep the gap before an
                // inline "Correct answer(s): c)" marker visible.
                const content =
                  inline && !part.text.endsWith("\n")
                    ? `${part.text.replace(/[ \t]+$/, "")} `
                    : part.text;
                return (
                  <CardMarkdown
                    key={partIndex}
                    content={content}
                    inline={inline}
                    zoomableImages={zoomableImages}
                    formatting={inline ? undefined : formatting}
                  />
                );
              })}
            </div>
          );
        }
        if (group.kind === "user_note" || group.kind === "ai_note") {
          return (
            <NoteGroup
              key={index}
              role={group.kind === "user_note" ? "user" : "ai"}
              text={group.text}
              zoomableImages={zoomableImages}
              formatting={formatting}
            />
          );
        }
        if (group.kind === "hint") {
          return (
            <HintGroup
              key={index}
              text={group.text}
              zoomableImages={zoomableImages}
              formatting={formatting}
            />
          );
        }
        if (group.kind === "type") {
          const key = typeSegmentKey(group.modifiers, group.text);
          return (
            <TypeGroup
              key={index}
              text={group.text}
              modifiers={group.modifiers}
              value={typedValues[key] ?? ""}
              onChange={onTypedChange}
              onEnter={onTypedEnter}
              revealed={revealed}
              correct={typedCorrect?.(key) ?? null}
            />
          );
        }
        if (pending) {
          return (
            <p
              key={index}
              className={[styles.pending, "fsrs-pending"].join(" ")}
            >
              Shuffling options…
            </p>
          );
        }
        if (choices.length === 0) {
          return null;
        }
        return (
          <ul
            key={index}
            className={[styles.choices, "fsrs-choices"].join(" ")}
          >
            {choices.map((row) => {
              const isSelected = selected.has(row.key) || row.selected === true;
              if (mode === "select") {
                return (
                  <li key={row.key}>
                    <label
                      className={[
                        styles.choice,
                        "fsrs-choice",
                        isSelected ? styles.choiceSelected : "",
                        isSelected ? "fsrs-choice--selected" : "",
                        disabled ? styles.choiceDisabled : "",
                        disabled ? "fsrs-choice--disabled" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-choice-letter={row.letter}
                      data-choice-key={row.key}
                      data-selected={isSelected ? "true" : undefined}
                      data-correct={
                        row.isCorrect === true ? "true" : undefined
                      }
                    >
                      <span
                        className={[
                          styles.control,
                          "fsrs-choice-control",
                        ].join(" ")}
                      >
                        <input
                          type={
                            selection === "multiple" ? "checkbox" : "radio"
                          }
                          name={groupName}
                          checked={isSelected}
                          disabled={disabled}
                          onChange={() => choose(row.key)}
                          aria-label={`Choice ${row.letter} ${row.text}`}
                        />
                      </span>
                      <span
                        className={[styles.letter, "fsrs-choice-letter"].join(
                          " ",
                        )}
                      >
                        {row.letter}
                      </span>
                      <span
                        className={[
                          styles.choiceText,
                          "fsrs-choice-text",
                        ].join(" ")}
                      >
                        <CardMarkdown content={row.text} inline />
                      </span>
                    </label>
                  </li>
                );
              }
              return (
                <li key={row.key}>
                  <div
                    className={[
                      styles.choice,
                      rowClass(row, mode, isSelected),
                      "fsrs-choice",
                      resultChoiceModifier(row, mode, isSelected),
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    data-choice-letter={row.letter}
                    data-choice-key={row.key}
                    data-correct={
                      row.isCorrect === true ? "true" : undefined
                    }
                    data-selected={isSelected ? "true" : undefined}
                    aria-label={`${row.letter} ${row.text}${
                      row.isCorrect === true
                        ? " (correct)"
                        : isSelected
                          ? " (your answer)"
                          : ""
                    }`}
                  >
                    <span
                      className={[styles.letter, "fsrs-choice-letter"].join(" ")}
                    >
                      {row.letter}
                    </span>
                    <span
                      className={[
                        styles.choiceText,
                        "fsrs-choice-text",
                      ].join(" ")}
                    >
                      <CardMarkdown content={row.text} inline />
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        );
      });

  const label = (text: string) => (
    <div className={[styles.fieldLabel, "fsrs-field-label"].join(" ")}>
      {text}
    </div>
  );

  const questionField = (list: CardSegmentGroup[]) => (
    <section
      className={[
        styles.field,
        styles.fieldQuestion,
        "fsrs-field fsrs-field--question",
      ].join(" ")}
      data-field-role="question"
    >
      {label("Question")}
      {renderGroups(list)}
    </section>
  );

  const answerField = (list: CardSegmentGroup[]) => (
    <section
      className={[
        styles.field,
        styles.fieldAnswer,
        "fsrs-field fsrs-field--answer",
      ].join(" ")}
      data-field-role="answer"
    >
      {label("Answer")}
      {renderGroups(list)}
    </section>
  );

  let body;
  if (fieldFrame === "answer" && framed) {
    body = (
      <>
        {framed.question.length > 0 ? questionField(framed.question) : null}
        {framed.answer.length > 0 ? answerField(framed.answer) : null}
        {renderGroups(framed.rest)}
      </>
    );
  } else if (fieldFrame === "question") {
    body = questionField(groups);
  } else {
    body = renderGroups(groups);
  }

  return (
    <div
      className={[styles.segments, "fsrs-segments", className]
        .filter(Boolean)
        .join(" ")}
    >
      {body}
    </div>
  );
}

import { useId, useMemo } from "react";

import { CardMarkdown } from "./CardMarkdown";
import {
  groupSegments,
  type CardSegment,
  type ChoiceRow,
} from "./cardSegments";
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
}: TemplateSegmentsProps) {
  const groupName = useId();
  const selected = new Set(selectedKeys);
  const groups = useMemo(
    () => groupSegments(segments, correctAnswers),
    [correctAnswers, segments],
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

  return (
    <div
      className={[styles.segments, className].filter(Boolean).join(" ")}
    >
      {groups.map((group, index) => {
        if (group.kind === "markdown") {
          return (
            <div
              key={index}
              className={styles.text}
              data-segment-kind="text"
            >
              {group.parts.map((part, partIndex) => {
                if (part.kind === "correct_answers") {
                  return (
                    <span
                      key={partIndex}
                      className={styles.correctAnswers}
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
                  />
                );
              })}
            </div>
          );
        }
        if (pending) {
          return (
            <p key={index} className={styles.pending}>
              Shuffling options…
            </p>
          );
        }
        if (choices.length === 0) {
          return null;
        }
        return (
          <ul key={index} className={styles.choices}>
            {choices.map((row) => {
              const isSelected = selected.has(row.key) || row.selected === true;
              if (mode === "select") {
                return (
                  <li key={row.key}>
                    <label
                      className={[
                        styles.choice,
                        isSelected ? styles.choiceSelected : "",
                        disabled ? styles.choiceDisabled : "",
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
                      <span className={styles.control}>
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
                      <span className={styles.letter}>{row.letter}</span>
                      <span className={styles.choiceText}>
                        <CardMarkdown content={row.text} inline />
                      </span>
                    </label>
                  </li>
                );
              }
              return (
                <li key={row.key}>
                  <div
                    className={[styles.choice, rowClass(row, mode, isSelected)]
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
                    <span className={styles.letter}>{row.letter}</span>
                    <span className={styles.choiceText}>
                      <CardMarkdown content={row.text} inline />
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        );
      })}
    </div>
  );
}

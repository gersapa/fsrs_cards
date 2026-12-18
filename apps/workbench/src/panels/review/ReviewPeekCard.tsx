import {
  useCallback,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
} from "react";

import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import type { CardMarkdownFormatting } from "../../noteTypes/inlineFormatSelection";
import { OcclusionCard } from "../../noteTypes/OcclusionCard";
import { occlusionViewFromContent } from "../../noteTypes/occlusion";
import {
  TemplateSegments,
  typeSegmentKey,
} from "../../noteTypes/TemplateSegments";
import { scopedCardCss } from "../../noteTypes/defaultCardCss";

import {
  historyChoiceRows,
  historyCorrectAnswers,
  historyInlineTypedCorrect,
  historyTypedCorrect,
  type PeekSide,
  type ReviewHistoryEntry,
} from "./reviewPeekHistory";
import { selectionModeFor } from "./reviewStream";
import { truncateNoteTypeName } from "./reviewKicker";
import { useCardBodyHeightVar } from "./useCardBodyHeightVar";
import styles from "./ReviewPanel.module.css";

export interface ReviewPeekCardProps {
  entry: ReviewHistoryEntry;
  side: PeekSide;
  position: number;
  total: number;
  ratingLabel: string | null;
  articleRef: Ref<HTMLElement>;
  /** Past-card marker and side control for the top row. */
  controls?: ReactNode;
  footer?: ReactNode;
  /** Inline formatting for the past card's rendered note fields. */
  formatting?: CardMarkdownFormatting;
  /** Selection menu fallback for text outside the formattable fields. */
  onContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
  /** Double-click delegation for opening an inline library image. */
  onDoubleClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  /** Single-click delegation for a back-side zoomable image. */
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
}

/**
 * Read-only rendering of a graded card. It mirrors the live card branches with
 * no grade or input handler; the only write it can request is the same inline
 * field formatting as the live card.
 */
export function ReviewPeekCard({
  entry,
  side,
  position,
  total,
  ratingLabel,
  articleRef,
  controls,
  footer,
  formatting,
  onContextMenu,
  onDoubleClick,
  onClick,
}: ReviewPeekCardProps) {
  const [cardBodyElement, setCardBodyElement] = useState<HTMLElement | null>(
    null,
  );
  useCardBodyHeightVar(cardBodyElement);
  const content = entry.card.content;
  const isMultipleChoice = content.kind === "multiple_choice";
  const occlusion = occlusionViewFromContent(content.occlusion);
  const isImageOcclusion = occlusion !== null;
  const frontSegments = content.front_segments ?? [];
  const answerSegments = content.answer_segments ?? [];
  const mcFreeRecall =
    isMultipleChoice && !frontSegments.some((segment) => segment.kind === "choices");
  const multiSelect =
    isMultipleChoice && selectionModeFor(content) === "multiple";

  const inlineTypeSegments = useMemo(() => {
    const unique = new Map<
      string,
      { text: string; modifiers: string[] }
    >();
    for (const segment of [...frontSegments, ...answerSegments]) {
      if (segment.kind !== "type") {
        continue;
      }
      const key = typeSegmentKey(segment.modifiers, segment.text);
      if (!unique.has(key)) {
        unique.set(key, {
          text: segment.text,
          modifiers: segment.modifiers,
        });
      }
    }
    return [...unique.entries()].map(([key, value]) => ({ key, ...value }));
  }, [answerSegments, frontSegments]);
  const hasInlineType = inlineTypeSegments.length > 0;
  const typedAnswer =
    !isMultipleChoice && !hasInlineType && content.answer_mode === "typed";
  const typedCorrect = typedAnswer ? historyTypedCorrect(entry) : null;
  const inlineTypedCorrect = useCallback(
    (key: string): boolean | null => {
      const segment = inlineTypeSegments.find((item) => item.key === key);
      if (!segment) {
        return null;
      }
      return historyInlineTypedCorrect(entry, key, segment);
    },
    [entry, inlineTypeSegments],
  );
  const cardCss = useMemo(
    () => scopedCardCss(content.css ?? "", content.kind, styles.cardScope),
    [content.css, content.kind],
  );
  const choiceRows = useMemo(
    () => historyChoiceRows(entry, side === "back"),
    [entry, side],
  );
  const correctAnswers = useMemo(
    () => (side === "back" ? historyCorrectAnswers(entry) : ""),
    [entry, side],
  );

  return (
    <article
      ref={articleRef}
      className={`${styles.card} card ${styles.cardScope}`}
      data-testid="review-peek-card"
      data-card-side={side}
      tabIndex={-1}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      onClick={onClick}
      aria-label={`Past card ${position} of ${total}${
        ratingLabel ? `, rated ${ratingLabel}` : ""
      }, ${side} side, past card`}
    >
      <style>{cardCss}</style>
      <div
        className={styles.cardBody}
        data-testid="review-peek-card-body"
        ref={setCardBodyElement}
      >
        <div className={styles.cardColumn}>
        <div className={`${styles.cardTop} ${styles.peekCardTop}`}>
          <p className={styles.kicker}>
            <span
              className={styles.noteTypeName}
              title={content.note_type_name}
              aria-label={content.note_type_name}
            >
              {truncateNoteTypeName(content.note_type_name)}
            </span>
            <span className={styles.kickerRest}>
              {" · "}
              {content.template_name}
            </span>
          </p>
          {controls}
        </div>
        <div className={styles.sheet} data-testid="review-peek-card-sheet">
        <div className={styles.sheetInner}>
        {isImageOcclusion && occlusion ? (
          <section
            className={styles.fieldRow}
            data-field-role={side === "back" ? "answer" : "question"}
          >
            <div className={styles.fieldLabel}>
              {side === "back" ? "Answer" : "Question"}
            </div>
            <div data-card-side={side}>
              <OcclusionCard
                content={occlusion}
                revealed={side === "back"}
                controls={false}
                className={styles.question}
              />
            </div>
          </section>
        ) : isMultipleChoice ? (
          side === "back" ? (
            <section className={styles.fieldRow} data-field-role="answer">
              <div className={styles.fieldLabel}>Answer</div>
              <div data-card-side="back">
                <TemplateSegments
                  segments={answerSegments}
                  choices={choiceRows}
                  mode="result"
                  selectedKeys={[...entry.selectedOptionIds]}
                  correctAnswers={correctAnswers}
                  className={styles.templateBack}
                  zoomableImages
                  formatting={formatting}
                />
              </div>
              {mcFreeRecall ? null : (
                <p className={styles.answer} data-card-side="back">
                  {entry.presentation?.is_correct ? "Correct" : "Incorrect"}
                </p>
              )}
            </section>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div data-card-side="front">
                <TemplateSegments
                  segments={frontSegments}
                  choices={choiceRows}
                  mode="select"
                  selection={multiSelect ? "multiple" : "single"}
                  selectedKeys={[...entry.selectedOptionIds]}
                  disabled
                  className={styles.question}
                  formatting={formatting}
                />
              </div>
            </section>
          )
        ) : side === "front" ? (
          frontSegments.length > 0 ? (
            <div className={styles.question} data-card-side="front">
              <TemplateSegments
                segments={frontSegments}
                mode="static"
                typedValues={entry.typedInputs}
                fieldFrame="question"
                formatting={formatting}
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div className={styles.question} data-card-side="front">
                <CardMarkdown
                  content={content.question}
                  formatting={formatting}
                />
              </div>
            </section>
          )
        ) : null}

        {typedAnswer && side === "front" ? (
          <input
            className={styles.typedInput}
            aria-label="Previously typed answer"
            value={entry.typedInput}
            readOnly
            disabled
          />
        ) : null}

        {side === "back" &&
        !isImageOcclusion &&
        !isMultipleChoice &&
        answerSegments.length === 0 ? (
          frontSegments.length > 0 ? (
            <div className={styles.question} data-card-side="front">
              <TemplateSegments
                segments={frontSegments}
                mode="static"
                typedValues={entry.typedInputs}
                fieldFrame="question"
                formatting={formatting}
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div className={styles.question} data-card-side="front">
                <CardMarkdown
                  content={content.question}
                  formatting={formatting}
                />
              </div>
            </section>
          )
        ) : null}

        {side === "back" ? (
          isImageOcclusion || isMultipleChoice ? null : answerSegments.length > 0 ? (
            <div className={styles.answer} data-card-side="back">
              <TemplateSegments
                segments={answerSegments}
                mode="static"
                typedValues={entry.typedInputs}
                revealed
                typedCorrect={inlineTypedCorrect}
                zoomableImages
                fieldFrame="answer"
                formatting={formatting}
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="answer">
              <div className={styles.fieldLabel}>Answer</div>
              <div className={styles.answer} data-card-side="back">
                <CardMarkdown
                  content={content.answer}
                  zoomableImages
                  formatting={formatting}
                />
              </div>
            </section>
          )
        ) : null}

        {side === "back" && typedAnswer ? (
          <p className={styles.typedResult} data-card-side="back">
            Your answer: “{entry.typedInput}” —{" "}
            {typedCorrect ? "Correct" : "Incorrect"}
          </p>
        ) : null}
        </div>
        </div>
        </div>
      </div>
      {footer}
    </article>
  );
}

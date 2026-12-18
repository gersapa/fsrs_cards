/**
 * The floating Preview window opened from Quick Find.
 *
 * It mirrors the Review card at repetition time: the note-type · template
 * kicker, the framed question/answer sheet with template CSS, and the review
 * footer (Show answer on the front, the four ratings on the answered side).
 * It is read-only: revealing, choosing an option, or clicking a rating only
 * changes this preview and never writes.
 */

import type {
  NoteOut,
  SessionCardContentOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { previewWindowBoxPreference } from "../../noteEditor/previewWindowPreferences";
import { scopedCardCss } from "../../noteTypes/defaultCardCss";
import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import { OcclusionCard } from "../../noteTypes/OcclusionCard";
import { occlusionViewFromContent } from "../../noteTypes/occlusion";
import {
  TemplateSegments,
  typeSegmentKey,
} from "../../noteTypes/TemplateSegments";
import type { ChoiceRow } from "../../noteTypes/cardSegments";
import { correctAnswerLetters, formatCorrectAnswers } from "../../noteTypes/cardSegments";
import {
  getGradingButtonStyle,
  subscribeGradingButtonStyle,
  type GradingButtonStyle,
} from "../../theme/gradingButtons";
import gradingStyles from "../../theme/gradingButtons.module.css";
import { FloatingWindow } from "../FloatingWindow";
import { typedAnswerMatches, typedSegmentMatches } from "../typedAnswer";
import { quickFindChoiceRows } from "./QuickFindCard";
import styles from "./CardPreviewWindow.module.css";

/** Above Quick Find (160) and its row menu (170). */
const PREVIEW_WINDOW_Z_INDEX = 175;

const RATING_LABELS: Record<number, string> = {
  1: "Again",
  2: "Hard",
  3: "Good",
  4: "Easy",
};

const GRADING_STYLE_CLASS: Record<GradingButtonStyle, string> = {
  "tinted-fill": gradingStyles.tint ?? "",
  "soft-wash": gradingStyles.wash ?? "",
  "tinted-outline": gradingStyles.outline ?? "",
};

export type CardPreviewWindowState =
  | { status: "loading"; cardId: string }
  | {
      status: "ready";
      cardId: string;
      content: SessionCardContentOut;
      note: NoteOut | null;
    }
  | { status: "error"; cardId: string; message: string };

export interface CardPreviewWindowProps {
  state: CardPreviewWindowState;
  container: Element | null;
  onClose: () => void;
}

export function CardPreviewWindow({
  state,
  container,
  onClose,
}: CardPreviewWindowProps) {
  return (
    <FloatingWindow
      title="Preview"
      ariaLabel="Preview"
      closeLabel="Close preview"
      resizeLabel="Resize preview window"
      onClose={onClose}
      container={container}
      modal={false}
      frame="bare"
      surfaceRole="region"
      preferredWidthFraction={0.8}
      preferredHeightFraction={0.8}
      maxWidthFraction={0.8}
      maxHeightFraction={0.8}
      minWidth={420}
      minHeight={320}
      testId="preview-window"
      rememberBox={previewWindowBoxPreference}
      layerZIndex={PREVIEW_WINDOW_Z_INDEX}
    >
      {state.status === "loading" ? (
        <div className={styles.surface}>
          <p className={styles.loading} role="status">
            Loading card…
          </p>
        </div>
      ) : state.status === "error" ? (
        <div className={styles.surface}>
          <p className={styles.error} role="alert">
            {state.message}
          </p>
        </div>
      ) : (
        <CardPreviewBody content={state.content} note={state.note} />
      )}
    </FloatingWindow>
  );
}

interface CardPreviewBodyProps {
  content: SessionCardContentOut;
  note: NoteOut | null;
}

function CardPreviewBody({ content, note }: CardPreviewBodyProps) {
  const rawId = useId().replace(/:/g, "");
  const scopeClass = `card-preview-${rawId}`;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null,
  );
  const setScrollNode = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    setScrollElement(node);
  }, []);

  const [revealed, setRevealed] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [typedInputs, setTypedInputs] = useState<Record<string, string>>({});
  const [typedInput, setTypedInput] = useState("");
  const [gradingStyle, setGradingStyle] =
    useState<GradingButtonStyle>(getGradingButtonStyle);

  useEffect(
    () =>
      subscribeGradingButtonStyle(() =>
        setGradingStyle(getGradingButtonStyle()),
      ),
    [],
  );
  const gradingStyleClass = GRADING_STYLE_CLASS[gradingStyle];

  // Publish the visible body height so card media can fit inside the window.
  useEffect(() => {
    if (scrollElement === null) {
      return;
    }
    const apply = () => {
      const height = scrollElement.clientHeight;
      if (height > 0) {
        scrollElement.style.setProperty(
          "--review-card-body-height",
          `${height}px`,
        );
      }
    };
    apply();
    if (typeof ResizeObserver === "undefined") {
      return () => {
        scrollElement.style.removeProperty("--review-card-body-height");
      };
    }
    const observer = new ResizeObserver(apply);
    observer.observe(scrollElement);
    return () => {
      observer.disconnect();
      scrollElement.style.removeProperty("--review-card-body-height");
    };
  }, [scrollElement]);

  const frontSegments = content.front_segments ?? [];
  const answerSegments = content.answer_segments ?? [];
  const isMultipleChoice = content.kind === "multiple_choice";
  const occlusion = useMemo(
    () => occlusionViewFromContent(content.occlusion),
    [content.occlusion],
  );
  const isImageOcclusion = occlusion !== null;
  const mcFreeRecall =
    isMultipleChoice &&
    !frontSegments.some((segment) => segment.kind === "choices");
  const multiSelect =
    isMultipleChoice && content.multiple_correct_answers;

  const choiceRows = useMemo<ChoiceRow[]>(
    () =>
      quickFindChoiceRows(content, note, {
        side: revealed ? "back" : "front",
        selectedOptionIds,
      }),
    [content, note, revealed, selectedOptionIds],
  );
  const correctAnswersText = useMemo(() => {
    if (!isMultipleChoice || !revealed) {
      return "";
    }
    return formatCorrectAnswers(correctAnswerLetters(choiceRows));
  }, [choiceRows, isMultipleChoice, revealed]);
  const choiceVerdict = useMemo(() => {
    if (!isMultipleChoice || mcFreeRecall) {
      return null;
    }
    const selected = choiceRows
      .filter((row) => selectedOptionIds.includes(row.key) || row.selected)
      .map((row) => row.key);
    if (selected.length === 0) {
      return null;
    }
    const correct = choiceRows
      .filter((row) => row.isCorrect === true)
      .map((row) => row.key);
    if (selected.length !== correct.length) {
      return false;
    }
    const chosen = new Set(selected);
    return correct.every((key) => chosen.has(key));
  }, [choiceRows, isMultipleChoice, mcFreeRecall, selectedOptionIds]);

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
    !isMultipleChoice &&
    !hasInlineType &&
    content.answer_mode === "typed";
  const typedCorrect = typedAnswer
    ? typedAnswerMatches(
        typedInput,
        content.typed_answer ?? content.answer ?? "",
      )
    : null;
  const inlineTypedCorrect = useCallback(
    (key: string): boolean | null => {
      const segment = inlineTypeSegments.find((entry) => entry.key === key);
      if (!segment) {
        return null;
      }
      return typedSegmentMatches(
        typedInputs[key] ?? "",
        segment.text,
        segment.modifiers,
      );
    },
    [inlineTypeSegments, typedInputs],
  );
  const changeTypedInput = useCallback((key: string, value: string) => {
    setTypedInputs((current) => ({ ...current, [key]: value }));
  }, []);

  const cardCss = useMemo(
    () => scopedCardCss(content.css ?? "", content.kind, scopeClass),
    [content.css, content.kind, scopeClass],
  );

  function resetPreview() {
    setRevealed(false);
    setSelectedOptionIds([]);
    setTypedInputs({});
    setTypedInput("");
    scrollRef.current?.scrollTo({ top: 0 });
  }

  function revealAnswer() {
    setRevealed(true);
    scrollRef.current?.scrollTo({ top: 0 });
  }

  let fields;
  if (isImageOcclusion && occlusion) {
    fields = (
      <section
        className={styles.fieldRow}
        data-field-role={revealed ? "answer" : "question"}
      >
        <div className={styles.fieldLabel}>
          {revealed ? "Answer" : "Question"}
        </div>
        <div data-card-side={revealed ? "back" : "front"}>
          <OcclusionCard
            content={occlusion}
            revealed={revealed}
            controls={false}
            className={styles.question}
          />
        </div>
      </section>
    );
  } else if (isMultipleChoice) {
    fields = revealed ? (
      <section className={styles.fieldRow} data-field-role="answer">
        <div className={styles.fieldLabel}>Answer</div>
        <div data-card-side="back">
          <TemplateSegments
            segments={answerSegments}
            choices={choiceRows}
            mode="result"
            selectedKeys={selectedOptionIds}
            correctAnswers={correctAnswersText}
            className={styles.templateBack}
            zoomableImages
          />
        </div>
        {choiceVerdict === null ? null : (
          <p className={styles.answer} data-card-side="back">
            {choiceVerdict ? "Correct" : "Incorrect"}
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
            selectedKeys={selectedOptionIds}
            onSelectionChange={setSelectedOptionIds}
            className={styles.question}
          />
        </div>
      </section>
    );
  } else {
    fields = (
      <>
        {!revealed ? (
          frontSegments.length > 0 ? (
            <div className={styles.question} data-card-side="front">
              <TemplateSegments
                segments={frontSegments}
                mode="static"
                typedValues={typedInputs}
                onTypedChange={changeTypedInput}
                onTypedEnter={revealAnswer}
                fieldFrame="question"
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div className={styles.question} data-card-side="front">
                <CardMarkdown content={content.question} />
              </div>
            </section>
          )
        ) : null}

        {typedAnswer && !revealed ? (
          <input
            className={styles.typedInput}
            aria-label="Type the answer"
            value={typedInput}
            onChange={(event) => setTypedInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                revealAnswer();
              }
            }}
          />
        ) : null}

        {revealed && answerSegments.length === 0 ? (
          frontSegments.length > 0 ? (
            <div className={styles.question} data-card-side="front">
              <TemplateSegments
                segments={frontSegments}
                mode="static"
                typedValues={typedInputs}
                fieldFrame="question"
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div className={styles.question} data-card-side="front">
                <CardMarkdown content={content.question} />
              </div>
            </section>
          )
        ) : null}

        {revealed ? (
          answerSegments.length > 0 ? (
            <div className={styles.answer} data-card-side="back">
              <TemplateSegments
                segments={answerSegments}
                mode="static"
                typedValues={typedInputs}
                onTypedChange={changeTypedInput}
                revealed
                typedCorrect={inlineTypedCorrect}
                zoomableImages
                fieldFrame="answer"
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="answer">
              <div className={styles.fieldLabel}>Answer</div>
              <div className={styles.answer} data-card-side="back">
                <CardMarkdown content={content.answer} zoomableImages />
              </div>
            </section>
          )
        ) : null}

        {revealed && typedAnswer ? (
          <p className={styles.typedResult} data-card-side="back">
            Your answer: “{typedInput}” —{" "}
            {typedCorrect ? "Correct" : "Incorrect"}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.surface}>
      <article
        className={`${styles.card} card ${scopeClass} ${styles.cardScope}`}
        data-card-side={revealed ? "back" : "front"}
      >
        <style>{cardCss}</style>
        <div
          className={styles.cardBody}
          data-testid="preview-card-body"
          ref={setScrollNode}
        >
          <div className={styles.cardColumn}>
            <div className={styles.cardTop}>
              <p className={styles.kicker}>
                <span
                  className={styles.noteTypeName}
                  title={content.note_type_name}
                >
                  {content.note_type_name}
                </span>
                <span className={styles.kickerRest}>
                  {" · "}
                  {content.template_name}
                </span>
              </p>
            </div>
            <div className={styles.sheet} data-testid="preview-card-sheet">
              <div className={styles.sheetInner}>{fields}</div>
            </div>
          </div>
        </div>
      </article>
      <div
        className={styles.actionBar}
        data-testid="preview-review-footer"
      >
        <div className={styles.actionCenter}>
          <div
            className={`${styles.actionPrimary} ${gradingStyleClass}`}
          >
            {revealed ? (
              <div
                className={`${styles.ratings} ${gradingStyles.grading} ${gradingStyleClass}`}
                data-testid="preview-ratings"
                data-grading-style={gradingStyle}
              >
                {[1, 2, 3, 4].map((rating) => (
                  <button
                    key={rating}
                    className={styles.rating}
                    type="button"
                    data-rating={rating}
                    title="Preview only — nothing is recorded"
                    onClick={resetPreview}
                  >
                    <span>{RATING_LABELS[rating]}</span>
                  </button>
                ))}
              </div>
            ) : (
              <button
                className={`${styles.primary} ${styles.actionButton}`}
                type="button"
                data-action="true"
                onClick={revealAnswer}
              >
                <span>Show answer</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import type { PresetOptionsOut } from "@fsrs-cards/api-client";

export type AutoAdvanceQuestionAction =
  PresetOptionsOut["auto_advance_question_action"];
export type AutoAdvanceAnswerAction =
  PresetOptionsOut["auto_advance_answer_action"];

export const REMINDER_CHOOSE_ANSWER =
  "Reminder: choose an answer when you are ready.";
export const REMINDER_REVEAL_ANSWER =
  "Reminder: reveal the answer when you are ready.";
export const REMINDER_RATE_CARD = "Reminder: rate this card when you are ready.";

/**
 * What the question timer does when it fires. `wait` means the timer fired but
 * the card stays on the question side with nothing else to do.
 */
export type QuestionAutoAdvance =
  | { kind: "reveal" }
  | { kind: "reminder"; message: string }
  | { kind: "wait" };

/**
 * A recognition (multiple-choice) card never reveals on a timer: the user must
 * submit an answer first, whichever question action the preset stores. Free
 * recall multiple-choice cards render as ordinary cards and follow the action.
 */
export function questionAutoAdvance(
  action: AutoAdvanceQuestionAction,
  options: { isMultipleChoice: boolean; multipleChoiceFreeRecall: boolean },
): QuestionAutoAdvance {
  if (options.isMultipleChoice && !options.multipleChoiceFreeRecall) {
    return action === "show_reminder"
      ? { kind: "reminder", message: REMINDER_CHOOSE_ANSWER }
      : { kind: "wait" };
  }
  return action === "show_reminder"
    ? { kind: "reminder", message: REMINDER_REVEAL_ANSWER }
    : { kind: "reveal" };
}

/** What the answer timer does when it fires: rate, or remind without rating. */
export type AnswerAutoAdvance =
  | { kind: "rate"; rating: 1 | 2 | 3 }
  | { kind: "reminder"; message: string };

export function answerAutoAdvance(
  action: AutoAdvanceAnswerAction,
): AnswerAutoAdvance {
  switch (action) {
    case "answer_again":
      return { kind: "rate", rating: 1 };
    case "answer_hard":
      return { kind: "rate", rating: 2 };
    case "answer_good":
      return { kind: "rate", rating: 3 };
    case "show_reminder":
      return { kind: "reminder", message: REMINDER_RATE_CARD };
  }
}

import type { NoteTypeOut } from "@fsrs-cards/api-client";

import type { CapturePreferences } from "../../noteTypes/capturePreferences";
import {
  captureClozeType,
  isCaptureShortcutType,
  parseCaptureSyntax,
  secondaryCaptureFieldName,
} from "../../noteTypes/captureSyntax";

/** Why a detected shortcut was left as text. */
export type FastAddCaptureNotice =
  | "manual-type"
  | "no-cloze"
  | "cloze-answer"
  | "split-answer";

export interface FastAddCaptureInput {
  question: string;
  answer: string;
  type: NoteTypeOut | null;
  /** Quick-add types available in the selector. */
  types: readonly NoteTypeOut[];
  preferences: CapturePreferences;
  /** False after the user picked a type with the selector. */
  allowAutoSwitch: boolean;
  /** Typed text converts on change; `::` splits only on paste and save. */
  source: "change" | "paste" | "save";
  cursor?: number | null;
}

export interface FastAddCaptureResult {
  question: string;
  answer: string;
  type: NoteTypeOut | null;
  /** The result moved the draft to a cloze type. */
  switched: boolean;
  /** The caller should replace the draft with the returned values. */
  handled: boolean;
  cursor: number | null;
  notice: FastAddCaptureNotice | null;
}

/**
 * Apply the two capture shortcuts to a Fast Add draft.
 *
 * `==answer|hint==` wins over `::`. A cloze switch is automatic only when the
 * type was not chosen by hand, the answer is empty, and a compatible cloze type
 * is available; otherwise the text is left literal and a notice explains why.
 */
export function prepareFastAddCapture(
  input: FastAddCaptureInput,
): FastAddCaptureResult {
  const {
    question,
    answer,
    type,
    types,
    preferences,
    allowAutoSwitch,
    source,
    cursor = null,
  } = input;
  const unchanged = (
    notice: FastAddCaptureNotice | null = null,
  ): FastAddCaptureResult => ({
    question,
    answer,
    type,
    switched: false,
    handled: false,
    cursor: null,
    notice,
  });

  if (!type || !isCaptureShortcutType(type)) {
    return unchanged();
  }

  const detection = parseCaptureSyntax(question, {
    cloze: false,
    split: false,
  });
  if (detection.detectedCloze) {
    if (!preferences.clozeSugar) {
      return unchanged();
    }
    const clozeType =
      type.kind === "cloze"
        ? type
        : captureClozeType(types, type);
    if (type.kind !== "cloze") {
      if (!clozeType) {
        return unchanged("no-cloze");
      }
      if (answer.trim() !== "") {
        return unchanged("cloze-answer");
      }
      if (!allowAutoSwitch) {
        return unchanged("manual-type");
      }
    }
    if (!clozeType) {
      return unchanged("no-cloze");
    }
    const converted = parseCaptureSyntax(question, {
      cloze: true,
      split: false,
      cursor,
    });
    return {
      question: converted.text,
      answer,
      type: clozeType,
      switched: type.kind !== "cloze",
      handled: true,
      cursor: converted.cursor,
      notice: null,
    };
  }

  if (!preferences.splitShortcut || source === "change") {
    return unchanged();
  }
  const second = secondaryCaptureFieldName(type);
  if (!second) {
    return unchanged();
  }
  if (answer.trim() !== "") {
    const detected = parseCaptureSyntax(question, {
      cloze: false,
      split: true,
    });
    return detected.detectedSplit ? unchanged("split-answer") : unchanged();
  }
  const split = parseCaptureSyntax(question, {
    cloze: false,
    split: true,
    cursor,
  });
  if (!split.split) {
    return unchanged(split.detectedSplit ? "split-answer" : null);
  }
  return {
    question: split.split.front,
    answer: split.split.back,
    type,
    switched: false,
    handled: true,
    cursor: split.split.front.length,
    notice: null,
  };
}

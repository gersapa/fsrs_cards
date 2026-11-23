/**
 * The selected Study Mode, remembered in this browser profile.
 *
 * SRS is the scheduling owner today. Exam mode is registered in the UI but
 * dormant and disabled: it stays visible until the new exam optimizer ships.
 */

import { profileStorage } from "./profileStorage";

export const STUDY_MODE_STORAGE = "fsrs-cards.study-mode.v1";

export type StudyMode = "srs" | "exam";

export const DEFAULT_STUDY_MODE: StudyMode = "srs";

function isStudyMode(value: unknown): value is StudyMode {
  return value === "srs" || value === "exam";
}

export function loadStudyMode(): StudyMode {
  try {
    const raw = profileStorage()?.getItem(STUDY_MODE_STORAGE);
    if (!raw) {
      return DEFAULT_STUDY_MODE;
    }
    const parsed: unknown = JSON.parse(raw);
    return isStudyMode(parsed) ? parsed : DEFAULT_STUDY_MODE;
  } catch {
    return DEFAULT_STUDY_MODE;
  }
}

export function saveStudyMode(mode: StudyMode): void {
  try {
    profileStorage()?.setItem(
      STUDY_MODE_STORAGE,
      JSON.stringify(mode),
    );
  } catch {
    // Storage can be unavailable; the selection still works for this mount.
  }
}

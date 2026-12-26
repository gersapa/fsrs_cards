import {
  readRememberedBox,
  saveRememberedBox,
  type FloatingBox,
} from "../../shell/floatingWindowGeometry";
import { profileStorage } from "../../shell/profileStorage";

/**
 * The floating Comments window's position and size are profile-scoped UI
 * state: they follow the desktop profile but are not part of the document
 * library, backups, or the host's backend settings.
 */
export const COMMENTS_WINDOW_GEOMETRY_KEY =
  "fsrs-cards.document.comments-window.geometry.v1";

function storageOrProfile(
  storage: Storage | null | undefined,
): Storage | null {
  if (storage === null) {
    return null;
  }
  return profileStorage(storage ?? null);
}

export function readCommentsWindowGeometry(
  storage?: Storage | null,
): FloatingBox | null {
  return readRememberedBox(
    storageOrProfile(storage),
    COMMENTS_WINDOW_GEOMETRY_KEY,
  );
}

export function saveCommentsWindowGeometry(
  box: FloatingBox,
  storage?: Storage | null,
): void {
  saveRememberedBox(storageOrProfile(storage), COMMENTS_WINDOW_GEOMETRY_KEY, box);
}

export const commentsWindowBoxPreference = {
  read: () => readCommentsWindowGeometry(),
  save: (box: FloatingBox) => saveCommentsWindowGeometry(box),
};

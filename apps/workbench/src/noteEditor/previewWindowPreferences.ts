import {
  readRememberedBox,
  saveRememberedBox,
  type FloatingBox,
} from "../shell/floatingWindowGeometry";
import { profileStorage } from "../shell/profileStorage";

/**
 * The Preview window's position and size are profile-scoped UI state: they
 * follow the desktop profile (and its monitors) but are not part of the note
 * library, backups, or the host's backend settings.
 */
export const PREVIEW_WINDOW_GEOMETRY_KEY =
  "fsrs-cards.note-editor.preview-window.geometry.v1";

function storageOrProfile(
  storage: Storage | null | undefined,
): Storage | null {
  if (storage === null) {
    return null;
  }
  return profileStorage(storage ?? null);
}

export function readPreviewWindowGeometry(
  storage?: Storage | null,
): FloatingBox | null {
  return readRememberedBox(
    storageOrProfile(storage),
    PREVIEW_WINDOW_GEOMETRY_KEY,
  );
}

export function savePreviewWindowGeometry(
  box: FloatingBox,
  storage?: Storage | null,
): void {
  saveRememberedBox(
    storageOrProfile(storage),
    PREVIEW_WINDOW_GEOMETRY_KEY,
    box,
  );
}

export const previewWindowBoxPreference = {
  read: () => readPreviewWindowGeometry(),
  save: (box: FloatingBox) => savePreviewWindowGeometry(box),
};

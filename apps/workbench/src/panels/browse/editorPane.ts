/**
 * Browser-local geometry for the embedded card editor. Like the saved-search
 * and column choices, dock and size are per-profile conveniences and hold no
 * content. The open/closed state is a per-user app setting (Settings → Browser
 * editor), so it follows the account and is never stored here.
 */
import { profileStorage } from "../../shell/profileStorage";

export type EditorDock = "bottom" | "right";

export interface EditorPanePrefs {
  open: boolean;
  dock: EditorDock;
  /** Percentage of the workspace taken by the editor (25–80). */
  size: number;
}

export const DEFAULT_EDITOR_PANE: EditorPanePrefs = {
  open: false,
  dock: "bottom",
  size: 60,
};

export const MIN_EDITOR_SIZE = 25;
export const MAX_EDITOR_SIZE = 80;

const STORAGE_KEY = "fsrs-cards.browse.editor-pane.v1";

export function clampEditorSize(size: number): number {
  if (!Number.isFinite(size)) {
    return DEFAULT_EDITOR_PANE.size;
  }
  return Math.min(MAX_EDITOR_SIZE, Math.max(MIN_EDITOR_SIZE, Math.round(size)));
}

export function normalizeEditorPane(value: unknown): EditorPanePrefs {
  if (typeof value !== "object" || value === null) {
    return { ...DEFAULT_EDITOR_PANE };
  }
  const candidate = value as Partial<EditorPanePrefs>;
  return {
    open:
      typeof candidate.open === "boolean"
        ? candidate.open
        : DEFAULT_EDITOR_PANE.open,
    dock: candidate.dock === "right" ? "right" : "bottom",
    size:
      typeof candidate.size === "number"
        ? clampEditorSize(candidate.size)
        : DEFAULT_EDITOR_PANE.size,
  };
}

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function loadEditorPane(storage = storageOrNull()): EditorPanePrefs {
  if (!storage) {
    return { ...DEFAULT_EDITOR_PANE };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) {
      return { ...DEFAULT_EDITOR_PANE };
    }
    // Older versions stored the open flag here; the account setting owns it.
    return { ...normalizeEditorPane(JSON.parse(raw)), open: false };
  } catch {
    return { ...DEFAULT_EDITOR_PANE };
  }
}

export function saveEditorPane(
  prefs: EditorPanePrefs,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    const normalized = normalizeEditorPane(prefs);
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ dock: normalized.dock, size: normalized.size }),
    );
  } catch {
    // Storage can be unavailable; the geometry simply does not persist.
  }
}

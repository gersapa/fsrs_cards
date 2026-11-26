/**
 * Per-profile color style for the four Review grading buttons.
 *
 * The choice is a single profile value, independent of the workbench color
 * theme. The rating hues are fixed; each style mixes them with the active
 * theme's surfaces so the same choice works in every palette.
 */
import { profileStorage } from "../shell/profileStorage";

export type GradingButtonStyle =
  | "tinted-fill"
  | "soft-wash"
  | "tinted-outline";

export const GRADING_BUTTON_STYLE_STORAGE_KEY =
  "fsrs-cards.review.grading-style.v1";

export const DEFAULT_GRADING_BUTTON_STYLE: GradingButtonStyle = "soft-wash";

const STYLES = new Set<GradingButtonStyle>([
  "tinted-fill",
  "soft-wash",
  "tinted-outline",
]);

export function normalizeGradingButtonStyle(
  value: unknown,
): GradingButtonStyle {
  return typeof value === "string" && STYLES.has(value as GradingButtonStyle)
    ? (value as GradingButtonStyle)
    : DEFAULT_GRADING_BUTTON_STYLE;
}

function storageOrNull(): Storage | null {
  try {
    return profileStorage();
  } catch {
    return null;
  }
}

export function loadGradingButtonStyle(
  storage = storageOrNull(),
): GradingButtonStyle {
  if (!storage) {
    return DEFAULT_GRADING_BUTTON_STYLE;
  }
  try {
    return normalizeGradingButtonStyle(
      storage.getItem(GRADING_BUTTON_STYLE_STORAGE_KEY),
    );
  } catch {
    return DEFAULT_GRADING_BUTTON_STYLE;
  }
}

let cached: GradingButtonStyle | null = null;
const listeners = new Set<() => void>();

/** The current style; a value saved this session survives blocked storage. */
export function getGradingButtonStyle(): GradingButtonStyle {
  if (cached === null) {
    cached = loadGradingButtonStyle();
  }
  return cached;
}

export function saveGradingButtonStyle(
  style: GradingButtonStyle,
  storage = storageOrNull(),
): GradingButtonStyle {
  const normalized = normalizeGradingButtonStyle(style);
  cached = normalized;
  try {
    storage?.setItem(GRADING_BUTTON_STYLE_STORAGE_KEY, normalized);
  } catch {
    // Storage can be unavailable; the choice lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeGradingButtonStyle(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

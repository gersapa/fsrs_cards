/**
 * Per-profile card text scale.
 *
 * The card faces start at `1em`; this preference multiplies that starting size
 * (25%–400%). It is stored in the active profile's browser storage and applied
 * as the `--card-font-scale` custom property, so template CSS still wins.
 */

import { profileStorage } from "../shell/profileStorage";

export const CARD_FONT_SCALE_STORAGE_KEY =
  "fsrs-cards.card-font-scale.v1";
export const DEFAULT_CARD_FONT_SCALE = 1;
export const MIN_CARD_FONT_SCALE = 0.25;
export const MAX_CARD_FONT_SCALE = 4;

export function clampCardFontScale(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_CARD_FONT_SCALE;
  }
  return Math.min(
    MAX_CARD_FONT_SCALE,
    Math.max(MIN_CARD_FONT_SCALE, value),
  );
}

export function loadCardFontScale(): number {
  try {
    const raw = profileStorage()?.getItem(CARD_FONT_SCALE_STORAGE_KEY);
    if (raw === null || raw === undefined) {
      return DEFAULT_CARD_FONT_SCALE;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed)
      ? clampCardFontScale(parsed)
      : DEFAULT_CARD_FONT_SCALE;
  } catch {
    return DEFAULT_CARD_FONT_SCALE;
  }
}

interface ScaleRoot {
  style: {
    setProperty(name: string, value: string): void;
  };
}

const registeredRoots = new Set<ScaleRoot>();

/** Set the scale on the document root and every registered detached window. */
export function applyCardFontScale(scale: number): number {
  const normalized = clampCardFontScale(scale);
  const targets = new Set<ScaleRoot>();
  if (typeof document !== "undefined") {
    targets.add(document.documentElement as unknown as ScaleRoot);
  }
  for (const root of registeredRoots) {
    targets.add(root);
  }
  for (const root of targets) {
    root.style.setProperty("--card-font-scale", String(normalized));
  }
  return normalized;
}

export function saveCardFontScale(scale: number): number {
  const normalized = clampCardFontScale(scale);
  try {
    profileStorage()?.setItem(
      CARD_FONT_SCALE_STORAGE_KEY,
      String(normalized),
    );
  } catch {
    // Storage can be unavailable; the scale lasts this session.
  }
  const applied = applyCardFontScale(normalized);
  if (typeof document !== "undefined") {
    document.dispatchEvent(
      new CustomEvent("fsrs-cards:card-font-scale-changed", {
        detail: { scale: applied },
      }),
    );
  }
  return applied;
}

/** One shortcut step: 5% within the 25%–400% range. */
export function stepCardFontScale(
  scale: number,
  direction: 1 | -1,
  step = 0.05,
): number {
  const next = Math.round((scale + direction * step) * 100) / 100;
  return clampCardFontScale(next);
}

/**
 * Ctrl/Cmd + wheel and Ctrl/Cmd +/- adjust the card text scale. A card-surface
 * handler that already consumed the event (the Media Library grid, an image
 * viewer) wins because this listens in the bubble phase.
 */
export function installCardFontScaleShortcuts(
  win: Window = window,
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      !(event.ctrlKey || event.metaKey)
    ) {
      return;
    }
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return;
    }
    let direction: 1 | -1 | null = null;
    if (
      event.key === "+" ||
      event.key === "=" ||
      event.code === "NumpadAdd"
    ) {
      direction = 1;
    } else if (
      event.key === "-" ||
      event.key === "_" ||
      event.code === "NumpadSubtract"
    ) {
      direction = -1;
    } else if (event.key === "0" || event.code === "Numpad0") {
      event.preventDefault();
      saveCardFontScale(DEFAULT_CARD_FONT_SCALE);
      return;
    }
    if (direction === null) {
      return;
    }
    event.preventDefault();
    saveCardFontScale(stepCardFontScale(loadCardFontScale(), direction));
  };

  const onWheel = (event: WheelEvent) => {
    if (
      event.defaultPrevented ||
      !(event.ctrlKey || event.metaKey)
    ) {
      return;
    }
    event.preventDefault();
    saveCardFontScale(
      stepCardFontScale(loadCardFontScale(), event.deltaY < 0 ? 1 : -1),
    );
  };

  win.addEventListener("keydown", onKeyDown);
  win.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    win.removeEventListener("keydown", onKeyDown);
    win.removeEventListener("wheel", onWheel);
  };
}

/** Keep a same-origin detached window in step; call the cleanup on close. */
export function registerCardFontRoot(root: ScaleRoot): () => void {
  registeredRoots.add(root);
  root.style.setProperty(
    "--card-font-scale",
    String(loadCardFontScale()),
  );
  return () => {
    registeredRoots.delete(root);
  };
}

/** Apply the stored scale and follow changes from another window. */
export function initCardFontScale(): void {
  applyCardFontScale(loadCardFontScale());
  if (typeof window === "undefined") {
    return;
  }
  window.addEventListener("storage", (event) => {
    if (
      event.key === null ||
      event.key.endsWith(CARD_FONT_SCALE_STORAGE_KEY)
    ) {
      applyCardFontScale(loadCardFontScale());
    }
  });
}

import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

import { FloatingWindow } from "../../shell/FloatingWindow";
import {
  theaterMaxWidthFraction,
  theaterScrimAlpha,
  type ReviewTheaterPreferences,
} from "../../shell/reviewTheaterPreferences";
import type { ReviewPresentation } from "./reviewPresentation";
import styles from "./ReviewPanel.module.css";

/** Keep in sync with `--z-review-surface` in tokens.css. */
const REVIEW_SURFACE_Z = 95;

/**
 * Menus opened from inside the Review surface must clear Focus/Theater, which
 * are fixed layers at `--z-review-surface` (95), while staying below the
 * command palette (100).
 */
export const REVIEW_MENU_Z = REVIEW_SURFACE_Z + 1;

export interface ReviewPresentationSurfaceProps {
  mode: ReviewPresentation;
  preferences: ReviewTheaterPreferences;
  rootRef: RefObject<HTMLElement | null>;
  ariaLabel: string;
  deckId?: string | null;
  /**
   * Theater-only slim chrome: the card runs edge to edge, the status meta and
   * timer dock at the bottom corners, and the action row centers on the window.
   * Falls back to the regular theater layout while peeking or showing stats.
   */
  slimChrome?: boolean;
  onExit: () => void;
  children: ReactNode;
}

/**
 * The Review pane's DOM surface for every render state.
 *
 * Normal and Focus return the mounted `<section>` directly. Theater keeps the
 * same section but renders it inside a borderless floating window over a scrim.
 * Changes are presentation-only: no layout save, no remount of ReviewPanel.
 */
export function ReviewPresentationSurface({
  mode,
  preferences,
  rootRef,
  ariaLabel,
  deckId,
  slimChrome = false,
  onExit,
  children,
}: ReviewPresentationSurfaceProps) {
  const surface = (
    <section
      ref={rootRef}
      className={`${styles.panel} ${mode === "focus" ? styles.focusSurface : ""}`}
      data-testid="review-panel"
      data-review-presentation={mode}
      data-review-layout={slimChrome ? "slim" : undefined}
      data-card-deck={deckId ?? undefined}
      aria-label={ariaLabel}
      tabIndex={-1}
    >
      {children}
    </section>
  );

  if (mode !== "theater") {
    return surface;
  }

  return (
    <>
      {rootRef.current
        ? createPortal(
            <div
              className={styles.theaterScrim}
              style={{
                background: `rgb(0 0 0 / ${theaterScrimAlpha(
                  preferences.backdropTransparency,
                )})`,
              }}
              data-testid="review-theater-scrim"
              aria-hidden="true"
            />,
            rootRef.current.ownerDocument.body,
          )
        : null}
      <FloatingWindow
        title="Review"
        ariaLabel="Review theater window"
        closeLabel="Close review theater"
        resizeLabel="Resize review theater"
        onClose={onExit}
        container={rootRef.current}
        frame="bare"
        surfaceRole="region"
        closeOnEscape={false}
        closeOnOutsidePointer
        layerZIndex={REVIEW_SURFACE_Z}
        preferredWidthFraction={theaterMaxWidthFraction(
          preferences.maxWidthPercent,
        )}
        preferredHeightFraction={0.8}
        maxWidthFraction={theaterMaxWidthFraction(
          preferences.maxWidthPercent,
        )}
        maxHeightFraction={0.9}
        minWidth={480}
        minHeight={360}
        testId="review-theater-window"
      >
        {surface}
      </FloatingWindow>
    </>
  );
}

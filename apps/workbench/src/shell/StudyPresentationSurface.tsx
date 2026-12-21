import {
  useCallback,
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { FloatingWindow } from "./FloatingWindow";
import {
  theaterMaxWidthFraction,
  theaterScrimAlpha,
  type ReviewTheaterPreferences,
} from "./reviewTheaterPreferences";
import type { StudyPresentation } from "./studyPresentation";
import styles from "./StudyPresentationSurface.module.css";

/** Keep in sync with `--z-review-surface` in tokens.css. */
const PRESENTATION_SURFACE_Z = 95;

/**
 * Menus opened from inside a presented surface must clear Focus/Theater, which
 * are fixed layers at `--z-review-surface` (95), while staying below the
 * command palette (100).
 */
export const PRESENTATION_MENU_Z = PRESENTATION_SURFACE_Z + 1;

type SectionProps = Omit<
  ComponentPropsWithoutRef<"section">,
  "ref" | "className" | "aria-label" | "tabIndex" | "data-testid"
> & {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface StudyPresentationSurfaceProps {
  mode: StudyPresentation;
  preferences: ReviewTheaterPreferences;
  rootRef: RefObject<HTMLElement | null>;
  className?: string;
  testId: string;
  ariaLabel: string;
  tabIndex?: number;
  sectionProps?: SectionProps;
  theaterTitle: string;
  theaterAriaLabel: string;
  theaterCloseLabel: string;
  theaterResizeLabel: string;
  theaterTestId: string;
  onExit: () => void;
  /** Rebind listeners when the surface moves to another owner document. */
  documentEpoch?: number;
  children: ReactNode;
}

/**
 * The Focus/Theater surface shared by Review and the Overview summary.
 *
 * Normal and Focus return the panel's section directly; Focus lifts it over
 * the workbench. Theater renders the same section inside a borderless
 * floating window over a scrim. Neither mode changes the saved dock layout.
 */
export function StudyPresentationSurface({
  mode,
  preferences,
  rootRef,
  className,
  testId,
  ariaLabel,
  tabIndex,
  sectionProps,
  theaterTitle,
  theaterAriaLabel,
  theaterCloseLabel,
  theaterResizeLabel,
  theaterTestId,
  onExit,
  documentEpoch,
  children,
}: StudyPresentationSurfaceProps) {
  const [surfaceElement, setSurfaceElement] = useState<HTMLElement | null>(
    null,
  );
  const attachSurface = useCallback(
    (node: HTMLElement | null) => {
      rootRef.current = node;
      setSurfaceElement(node);
    },
    [rootRef],
  );

  // While Focus or Theater covers the shell, keep focus in the presented
  // surface and Tab inside it. Portaled dialogs and the command palette are
  // outside the root and keep their own focus handling.
  useEffect(() => {
    if (mode === "normal" || surfaceElement === null) {
      return;
    }
    const root = surfaceElement;
    const owner = root.ownerDocument;
    const win = owner.defaultView ?? window;
    const currentFocus = owner.activeElement;
    if (!(currentFocus instanceof Node) || !root.contains(currentFocus)) {
      root.focus({ preventScroll: true });
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      // In Theater the surface lives inside the floating window, which
      // includes its close button and grip in the same Tab cycle.
      const host =
        mode === "theater"
          ? root.closest('[data-floating-window="true"]') ?? root
          : root;
      if (
        !host.contains(target) &&
        target !== owner.body &&
        target !== owner.documentElement
      ) {
        return;
      }
      const focusable = Array.from(
        host.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const active = owner.activeElement;
      if (!event.shiftKey && (active === last || active === root)) {
        event.preventDefault();
        first.focus();
      } else if (
        event.shiftKey &&
        (active === first || active === root)
      ) {
        event.preventDefault();
        last.focus();
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [documentEpoch, mode, surfaceElement]);

  const surface = (
    <section
      {...sectionProps}
      ref={attachSurface}
      className={[className, mode === "focus" ? styles.focusSurface : ""]
        .filter(Boolean)
        .join(" ")}
      data-testid={testId}
      data-presentation={mode}
      aria-label={ariaLabel}
      tabIndex={tabIndex}
    >
      {children}
    </section>
  );

  if (mode !== "theater") {
    return surface;
  }

  return (
    <>
      {surfaceElement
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
            surfaceElement.ownerDocument.body,
          )
        : null}
      <FloatingWindow
        title={theaterTitle}
        ariaLabel={theaterAriaLabel}
        closeLabel={theaterCloseLabel}
        resizeLabel={theaterResizeLabel}
        onClose={onExit}
        container={surfaceElement}
        frame="bare"
        surfaceRole="region"
        closeOnEscape={false}
        closeOnOutsidePointer
        layerZIndex={PRESENTATION_SURFACE_Z}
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
        testId={theaterTestId}
      >
        {surface}
      </FloatingWindow>
    </>
  );
}

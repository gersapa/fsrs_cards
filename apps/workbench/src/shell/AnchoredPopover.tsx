import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { ownerDocumentOf, ownerWindowOf } from "./portalTarget";
import styles from "./AnchoredPopover.module.css";

const MARGIN = 8;
const GAP = 6;

/**
 * A footer menu rendered in a portal so it cannot be clipped by an editor pane
 * or painted beneath a sibling surface (the Browser table, a floating window).
 *
 * It opens above the anchor, aligned to its left or right edge, and flips or
 * clamps only when the viewport leaves no room.
 */
export function AnchoredPopover({
  open,
  anchorRef,
  contentRef,
  align = "left",
  className,
  style,
  role,
  ariaLabel,
  testId,
  onKeyDown,
  children,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  contentRef?: RefObject<HTMLDivElement | null>;
  align?: "left" | "right";
  className?: string;
  /** Extra styles for the portaled surface; positioning stays computed. */
  style?: CSSProperties;
  role: string;
  ariaLabel: string;
  testId?: string;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  const ownRef = useRef<HTMLDivElement | null>(null);
  const ref = contentRef ?? ownRef;
  const [position, setPosition] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const anchor = anchorRef.current;
    const content = ref.current;
    if (!anchor || !content) {
      return;
    }
    const win = ownerWindowOf(anchor);
    const compute = () => {
      const rect = anchor.getBoundingClientRect();
      const width = content.offsetWidth;
      const preferred =
        align === "right" ? rect.right - width : rect.left;
      const left = Math.max(
        MARGIN,
        Math.min(preferred, win.innerWidth - width - MARGIN),
      );
      const aboveSpace = rect.top - GAP - MARGIN;
      const belowSpace = win.innerHeight - rect.bottom - GAP - MARGIN;
      const openAbove = aboveSpace >= 160 || aboveSpace >= belowSpace;
      const maxHeight = Math.max(
        120,
        Math.min(
          win.innerHeight - MARGIN * 2,
          openAbove ? aboveSpace : belowSpace,
        ),
      );
      const height = Math.min(content.offsetHeight, maxHeight);
      const top = openAbove
        ? rect.top - height - GAP
        : rect.bottom + GAP;
      setPosition({
        position: "fixed",
        top,
        left,
        right: "auto",
        bottom: "auto",
        opacity: 1,
        maxWidth: `calc(100vw - ${MARGIN * 2}px)`,
        maxHeight,
        overflowY: "auto",
      });
    };
    compute();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => compute());
    observer?.observe(content);
    win.addEventListener("resize", compute);
    win.addEventListener("scroll", compute, true);
    return () => {
      observer?.disconnect();
      win.removeEventListener("resize", compute);
      win.removeEventListener("scroll", compute, true);
    };
  }, [open, anchorRef, ref, align]);

  if (!open) {
    return null;
  }
  const anchor = anchorRef.current;
  if (!anchor) {
    return null;
  }
  const host =
    (anchor.closest("[data-editor-popover-host]") as HTMLElement | null) ??
    (anchor.closest('[data-floating-window="true"]') as HTMLElement | null) ??
    ownerDocumentOf(anchor).body;
  return createPortal(
    <div
      ref={ref}
      className={`${styles.popover} ${styles.popoverFloating}${
        className ? ` ${className}` : ""
      }`}
      style={{
        ...style,
        ...(position ?? {
          position: "fixed" as const,
          top: 0,
          left: 0,
          // Hidden by opacity, not visibility: a visibility:hidden node cannot
          // take focus, and the menu's own layout effect may focus an entry
          // before this component's positioning state has rendered.
          opacity: 0,
        }),
      }}
      role={role}
      aria-label={ariaLabel}
      data-testid={testId}
      data-editor-popover=""
      onKeyDown={onKeyDown}
    >
      {children}
    </div>,
    host,
  );
}

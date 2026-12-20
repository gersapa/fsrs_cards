import { createPortal } from "react-dom";

import { portalTargetOf } from "../shell/portalTarget";
import styles from "./SelectionFormatMenu.module.css";
import type { CaretRect } from "./inlineFormatSelection";

export interface CaretMarkerProps {
  rect: CaretRect;
  container: Element | null;
  layerZIndex?: number;
}

/** The visible caret placed by clicking rendered editable text. */
export function CaretMarker({
  rect,
  container,
  layerZIndex,
}: CaretMarkerProps) {
  return createPortal(
    <span
      className={styles.caretMarker}
      style={{
        left: rect.left,
        top: rect.top,
        height: rect.height,
        zIndex: layerZIndex ?? 70,
      }}
      data-testid="caret-marker"
      aria-hidden="true"
    />,
    portalTargetOf(container),
  );
}

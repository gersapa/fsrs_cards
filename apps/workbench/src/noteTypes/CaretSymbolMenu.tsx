import { createPortal } from "react-dom";

import { ContextMenu } from "../shell/ContextMenu";
import { portalTargetOf } from "../shell/portalTarget";
import { InlineSymbolGrid } from "./SelectionFormatMenu";
import styles from "./SelectionFormatMenu.module.css";
import type { CaretRect } from "./inlineFormatSelection";

export interface CaretSymbolMenuProps {
  /** Anchor for the palette, just below the caret. */
  x: number;
  y: number;
  caret: CaretRect;
  container: Element | null;
  busy?: boolean;
  layerZIndex?: number;
  testId?: string;
  markerTestId?: string;
  onInsert: (symbol: string) => void;
  onClose: () => void;
}

/**
 * A single click-placed caret with its compact study-symbol palette. The
 * caret is a visual marker; insertion still edits the source and saves
 * through the owning surface (ADR 0271).
 */
export function CaretSymbolMenu({
  x,
  y,
  caret,
  container,
  busy = false,
  layerZIndex,
  testId = "caret-symbol-menu",
  markerTestId = "caret-marker",
  onInsert,
  onClose,
}: CaretSymbolMenuProps) {
  return (
    <>
      {createPortal(
        <span
          className={styles.caretMarker}
          style={{
            left: caret.left,
            top: caret.top,
            height: caret.height,
            zIndex: layerZIndex ?? 70,
          }}
          data-testid={markerTestId}
          aria-hidden="true"
        />,
        portalTargetOf(container),
      )}
      <ContextMenu
        x={x}
        y={y}
        label="Insert symbol"
        container={container}
        layerZIndex={layerZIndex}
        testId={testId}
        width={220}
        header={
          <InlineSymbolGrid
            standalone
            busy={busy}
            onSelect={onInsert}
            testId="caret-symbol-controls"
          />
        }
        items={[]}
        onClose={onClose}
      />
    </>
  );
}

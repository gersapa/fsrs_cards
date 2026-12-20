import { ContextMenu } from "../shell/ContextMenu";
import { InlineSymbolGrid } from "./SelectionFormatMenu";

export interface CaretSymbolMenuProps {
  /** Anchor for the palette, just below the caret. */
  x: number;
  y: number;
  container: Element | null;
  busy?: boolean;
  layerZIndex?: number;
  testId?: string;
  onInsert: (symbol: string) => void;
  onClose: () => void;
}

/**
 * The symbols-only palette opened by right-clicking a bare caret. Formatting
 * controls stay with the text-selection menu; clicking a symbol inserts it at
 * the caret and saves through the owning surface (ADR 0272).
 */
export function CaretSymbolMenu({
  x,
  y,
  container,
  busy = false,
  layerZIndex,
  testId = "caret-symbol-menu",
  onInsert,
  onClose,
}: CaretSymbolMenuProps) {
  return (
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
  );
}

import type { CSSProperties } from "react";

import {
  HIGHLIGHT_CLASSES,
  HIGHLIGHT_COLORS,
  INLINE_SYMBOLS,
  highlightColorOf,
  highlightFormat,
  type InlineFormat,
  type InlineFormatState,
} from "./inlineFormat";
import styles from "./SelectionFormatMenu.module.css";

interface StyleButton {
  format: InlineFormat;
  label: string;
  glyph: string;
  className: string | undefined;
}

const STYLE_BUTTONS: readonly StyleButton[] = [
  { format: "bold", label: "Bold", glyph: "B", className: styles.boldGlyph },
  { format: "italic", label: "Italic", glyph: "I", className: styles.italicGlyph },
  {
    format: "underline",
    label: "Underline",
    glyph: "U",
    className: styles.underlineGlyph,
  },
  {
    format: "strike",
    label: "Strikethrough",
    glyph: "S",
    className: styles.strikeGlyph,
  },
  {
    format: "superscript",
    label: "Superscript",
    glyph: "x²",
    className: styles.superscriptGlyph,
  },
  {
    format: "subscript",
    label: "Subscript",
    glyph: "x₂",
    className: styles.subscriptGlyph,
  },
];

export function isFormatPressed(
  format: InlineFormat,
  active: InlineFormatState,
): boolean {
  switch (format) {
    case "bold":
      return active.bold;
    case "italic":
      return active.italic;
    case "underline":
      return active.underline;
    case "strike":
      return active.strike;
    case "superscript":
      return active.superscript;
    case "subscript":
      return active.subscript;
    default:
      return active.highlight === highlightColorOf(format);
  }
}

export interface InlineSymbolGridProps {
  busy?: boolean;
  onSelect: (symbol: string) => void;
  testId?: string;
  standalone?: boolean;
}

/** The study-symbol grid shared by the selection toolbar and caret menu. */
export function InlineSymbolGrid({
  busy = false,
  onSelect,
  testId = "selection-symbol-controls",
  standalone = false,
}: InlineSymbolGridProps) {
  return (
    <div
      className={[
        styles.symbolRow,
        standalone ? styles.symbolRowStandalone : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="group"
      aria-label="Insert symbol"
      data-testid={testId}
    >
      {INLINE_SYMBOLS.map((symbol) => (
        <button
          key={symbol.symbol}
          type="button"
          className={`${styles.button} ${styles.symbolButton}`}
          aria-label={symbol.label}
          title={symbol.label}
          data-symbol={symbol.symbol}
          disabled={busy}
          onClick={() => onSelect(symbol.symbol)}
        >
          {symbol.symbol}
        </button>
      ))}
    </div>
  );
}

export interface SelectionFormatToolbarProps {
  active: InlineFormatState;
  busy?: boolean;
  onFormat: (format: InlineFormat) => void;
  onDismiss: () => void;
  /** When provided, render the study-symbol grid below the highlight swatches. */
  onInsertSymbol?: (symbol: string) => void;
  style?: CSSProperties;
  className?: string;
  testId?: string;
}

/**
 * The visible toolbar: style toggles, five highlight swatches, and (when
 * symbol insertion is enabled) a study-symbol grid. Rendered as the header
 * of the right-click selection menu.
 */
export function SelectionFormatToolbar({
  active,
  busy = false,
  onFormat,
  onDismiss,
  onInsertSymbol,
  style,
  className,
  testId = "selection-format-controls",
}: SelectionFormatToolbarProps) {
  return (
    <div
      className={[styles.toolbar, className].filter(Boolean).join(" ")}
      style={style}
      role="toolbar"
      aria-label="Format selected text"
      aria-orientation="vertical"
      data-testid={testId}
      onMouseDown={(event) => {
        // Keep the text selection alive while a button is pressed.
        event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onDismiss();
        }
      }}
    >
      <div className={styles.row}>
        {STYLE_BUTTONS.map((button) => (
          <button
            key={button.format}
            type="button"
            className={[styles.button, button.className]
              .filter(Boolean)
              .join(" ")}
            aria-label={button.label}
            title={button.label}
            aria-pressed={isFormatPressed(button.format, active)}
            disabled={busy}
            onClick={() => onFormat(button.format)}
          >
            {button.glyph}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        {HIGHLIGHT_COLORS.map((color) => {
          const format = highlightFormat(color);
          const pressed = active.highlight === color;
          return (
            <button
              key={color}
              type="button"
              className={[styles.swatch, styles[`swatch_${color}`]]
                .filter(Boolean)
                .join(" ")}
              aria-label={`Highlight ${color}`}
              title={`Highlight ${color}`}
              aria-pressed={pressed}
              data-highlight={HIGHLIGHT_CLASSES[color]}
              disabled={busy}
              onClick={() => onFormat(format)}
            />
          );
        })}
      </div>
      {onInsertSymbol !== undefined ? (
        <InlineSymbolGrid
          busy={busy}
          onSelect={onInsertSymbol}
          testId="selection-symbol-controls"
        />
      ) : null}
    </div>
  );
}

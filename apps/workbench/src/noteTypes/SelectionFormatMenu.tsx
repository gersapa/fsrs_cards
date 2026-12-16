import type { CSSProperties } from "react";

import {
  HIGHLIGHT_CLASSES,
  HIGHLIGHT_COLORS,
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
    default:
      return active.highlight === highlightColorOf(format);
  }
}

export interface SelectionFormatToolbarProps {
  active: InlineFormatState;
  busy?: boolean;
  onFormat: (format: InlineFormat) => void;
  onDismiss: () => void;
  style?: CSSProperties;
  className?: string;
  testId?: string;
}

/**
 * The visible two-row toolbar: style toggles above five highlight swatches.
 * Rendered as the header of the right-click selection menu.
 */
export function SelectionFormatToolbar({
  active,
  busy = false,
  onFormat,
  onDismiss,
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
    </div>
  );
}

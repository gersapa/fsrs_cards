import { mdiImagePlus, mdiRedo, mdiUndo } from "@mdi/js";
import type { MouseEvent as ReactMouseEvent } from "react";

import { MdiIcon } from "../../noteEditor/MdiIcon";
import styles from "./DocumentEditorToolbar.module.css";

const TEXT_COLOURS = [
  ["", "Colour"],
  ["c-red", "Red text"],
  ["c-green", "Green text"],
  ["c-blue", "Blue text"],
  ["c-amber", "Amber text"],
  ["c-muted", "Muted text"],
  ["hl-yellow", "Yellow highlight"],
  ["hl-green", "Green highlight"],
  ["hl-blue", "Blue highlight"],
  ["hl-red", "Red highlight"],
] as const;

export interface DocumentEditorToolbarProps {
  disabled: boolean;
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  uploading: number;
  sourceShown: boolean;
  hint: string;
  onUndo(): void;
  onRedo(): void;
  onFormat(prefix: string, suffix: string, placeholder: string): void;
  onColour(className: string): void;
  onAlign(className: string): void;
  onOpenMediaMenu(event: ReactMouseEvent<HTMLButtonElement>): void;
  onImageUrl(): void;
  onOpenMediaLibrary(): void;
  onInsertLink(): void;
  onLinkSelectionToMedia(): void;
  onHorizontalRule(): void;
  onBullets(): void;
  onNumbered(): void;
  onIndent(spaces: number): void;
  onTrademark(): void;
  onToggleSource(): void;
}

/**
 * The document editor's formatting and insert toolbar. Its controls mirror the
 * note editor's field toolbar; note-type-only actions (cloze, choices, image
 * occlusion) have no meaning on a standalone document.
 */
export function DocumentEditorToolbar({
  disabled,
  busy,
  canUndo,
  canRedo,
  uploading,
  sourceShown,
  hint,
  onUndo,
  onRedo,
  onFormat,
  onColour,
  onAlign,
  onOpenMediaMenu,
  onImageUrl,
  onOpenMediaLibrary,
  onInsertLink,
  onLinkSelectionToMedia,
  onHorizontalRule,
  onBullets,
  onNumbered,
  onIndent,
  onTrademark,
  onToggleSource,
}: DocumentEditorToolbarProps) {
  return (
    <div
      className={styles.toolbar}
      role="toolbar"
      aria-label="Document editing"
      data-testid="document-editor-toolbar"
    >
      <div className={styles.row}>
        <button
          className={styles.button}
          type="button"
          aria-label="Undo edit"
          title="Undo (Ctrl+Z)"
          data-testid="document-undo"
          disabled={disabled || busy || !canUndo}
          onClick={onUndo}
        >
          <MdiIcon path={mdiUndo} />
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Redo edit"
          title="Redo (Ctrl+Shift+Z or Ctrl+Y)"
          data-testid="document-redo"
          disabled={disabled || busy || !canRedo}
          onClick={onRedo}
        >
          <MdiIcon path={mdiRedo} />
        </button>
        <span className={styles.divider} aria-hidden="true" />
        {(
          [
            ["B", "Bold", "**", "**", "bold"],
            ["I", "Italic", "*", "*", "italic"],
            ["U", "Underline", "<u>", "</u>", "text"],
            ["S", "Strikethrough", "~~", "~~", "text"],
            ["x²", "Superscript", "<sup>", "</sup>", "text"],
            ["x₂", "Subscript", "<sub>", "</sub>", "text"],
            ["▮", "Highlight", "<mark>", "</mark>", "text"],
          ] as const
        ).map(([glyph, label, prefix, suffix, placeholder]) => (
          <button
            key={label}
            className={styles.button}
            type="button"
            aria-label={label}
            title={
              label === "Bold"
                ? "Bold (**text**)"
                : label === "Italic"
                  ? "Italic (*text*)"
                  : label === "Underline"
                    ? "Underline (<u>text</u>)"
                    : label === "Strikethrough"
                      ? "Strikethrough (~~text~~)"
                      : label === "Superscript"
                        ? "Superscript (<sup>text</sup>)"
                        : label === "Subscript"
                          ? "Subscript (<sub>text</sub>)"
                          : "Highlight (<mark>text</mark>)"
            }
            disabled={disabled}
            onClick={() => onFormat(prefix, suffix, placeholder)}
          >
            {glyph}
          </button>
        ))}
        <select
          className={styles.select}
          aria-label="Text colour"
          value=""
          disabled={disabled}
          title="Colour the selection"
          onChange={(event) => {
            const choice = event.target.value;
            if (choice) {
              onColour(choice);
            }
          }}
        >
          {TEXT_COLOURS.map(([value, label]) => (
            <option key={label} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className={styles.divider} aria-hidden="true" />
        {(
          [
            ["⇤", "Align left", "align-left"],
            ["↔", "Align center", "align-center"],
            ["⇥", "Align right", "align-right"],
            ["≡", "Justify", "align-justify"],
          ] as const
        ).map(([glyph, label, alignment]) => (
          <button
            key={label}
            className={styles.button}
            type="button"
            aria-label={label}
            title={`${label} (<div class="${alignment}">…</div>)`}
            disabled={disabled}
            onClick={() => onAlign(alignment)}
          >
            {glyph}
          </button>
        ))}
        <span className={styles.divider} aria-hidden="true" />
        <button
          className={styles.button}
          type="button"
          aria-label="Insert media"
          aria-haspopup="menu"
          title="Insert media from the library or upload a file"
          disabled={disabled || uploading > 0}
          onClick={onOpenMediaMenu}
        >
          <MdiIcon path={mdiImagePlus} />
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Image from URL"
          title="Insert image from URL (![alt](https://…))"
          disabled={disabled || uploading > 0}
          onClick={onImageUrl}
        >
          URL
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Open media library"
          title="Open the media library"
          onClick={onOpenMediaLibrary}
        >
          🗂
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Insert link"
          title="Insert link ([text](https://…))"
          disabled={disabled}
          onClick={onInsertLink}
        >
          ↗
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Link selection to media"
          title="Link the selected text to an image in the media library ([text](media:…))"
          disabled={disabled}
          onClick={onLinkSelectionToMedia}
        >
          🖼↗
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Horizontal rule"
          title="Insert a horizontal rule"
          disabled={disabled}
          onClick={onHorizontalRule}
        >
          —
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Bulleted list"
          title="Prefix the selected lines with Markdown bullets"
          disabled={disabled}
          onClick={onBullets}
        >
          •≡
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Numbered list"
          title="Prefix the selected lines with numbers"
          disabled={disabled}
          onClick={onNumbered}
        >
          1≡
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Indent"
          title="Indent the selected lines"
          disabled={disabled}
          onClick={() => onIndent(1)}
        >
          →
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Outdent"
          title="Outdent the selected lines"
          disabled={disabled}
          onClick={() => onIndent(-1)}
        >
          ←
        </button>
        <button
          className={styles.button}
          type="button"
          aria-label="Trademark"
          title="Insert ™"
          disabled={disabled}
          onClick={onTrademark}
        >
          ™
        </button>
        <span className={styles.divider} aria-hidden="true" />
        <button
          className={styles.button}
          type="button"
          aria-label="Markdown source"
          aria-pressed={sourceShown}
          title={
            sourceShown
              ? "Show rendered links"
              : "Show Markdown source"
          }
          data-testid="document-source-toggle"
          disabled={disabled}
          onClick={onToggleSource}
        >
          &lt;&gt;
        </button>
      </div>
      <span className={styles.hint}>{hint}</span>
    </div>
  );
}

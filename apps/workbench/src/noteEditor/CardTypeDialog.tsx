import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import type { PreviewCard } from "../noteTypes/preview";
import { DialogFrame } from "../shell/DialogFrame";
import pickerStyles from "../shell/Picker.module.css";

/**
 * Pick which generated card face the editor previews.
 *
 * The choice is a preview-only setting, so it applies immediately and is not
 * part of the saved note. Template editing opens the existing Cards dialog.
 */
export function CardTypeDialog({
  cards,
  selectedIndex,
  busy = false,
  onSelect,
  onEditTemplates,
  onClose,
}: {
  cards: PreviewCard[];
  selectedIndex: number;
  busy?: boolean;
  onSelect: (index: number) => void;
  onEditTemplates: () => void;
  onClose: () => void;
}) {
  function handleKeyDown(event: ReactKeyboardEvent<HTMLUListElement>): void {
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ),
    );
    if (buttons.length === 0) {
      return;
    }
    const current = event.currentTarget.ownerDocument
      .activeElement as HTMLElement | null;
    const index = current instanceof HTMLButtonElement
      ? buttons.indexOf(current)
      : -1;
    let next: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      next = index < 0 ? 0 : (index + 1) % buttons.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      next = index < 0 ? buttons.length - 1 : (index - 1 + buttons.length) % buttons.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = buttons.length - 1;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    buttons[next]?.focus();
    onSelect(next);
  }

  return (
    <DialogFrame
      title="Card type"
      subject="card type"
      hint="Choose which generated card the preview shows. Templates are edited separately."
      helpTopic="card-types"
      testId="card-type-dialog"
      className={pickerStyles.pickerWindow}
      onClose={onClose}
    >
      <ul
        className={pickerStyles.list}
        role="radiogroup"
        aria-label="Card type"
        onKeyDown={handleKeyDown}
      >
        {cards.map((card, index) => (
          <li key={card.key}>
            <button
              className={
                index === selectedIndex
                  ? pickerStyles.rowActive
                  : pickerStyles.row
              }
              type="button"
              role="radio"
              aria-checked={index === selectedIndex}
              disabled={busy}
              onClick={() => onSelect(index)}
            >
              <span className={pickerStyles.rowLabel}>{card.label}</span>
            </button>
          </li>
        ))}
        {cards.length === 0 ? (
          <li className={pickerStyles.empty}>
            No cards are generated yet. Edit the templates to create one.
          </li>
        ) : null}
      </ul>
      <footer className={pickerStyles.footer}>
        <button
          className={pickerStyles.secondary}
          type="button"
          disabled={busy}
          onClick={onEditTemplates}
        >
          Edit templates…
        </button>
        <span className={pickerStyles.spacer} />
        <button
          className={pickerStyles.primary}
          type="button"
          disabled={busy}
          onClick={onClose}
        >
          Close
        </button>
      </footer>
    </DialogFrame>
  );
}

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EDITABLE = "input, textarea, select, [contenteditable='true']";

const ARROW_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
]);

export interface FocusTrapOptions {
  /**
   * Windows-style message box: Left/Right (and Up/Down) move the selection
   * between the dialog's action buttons, and Enter presses the selected one.
   * Off by default because dialogs with inputs and lists use the arrows
   * themselves.
   */
  arrowNavigation?: boolean;
}

/**
 * Trap focus inside a modal, restore it when the dialog closes, and — when
 * `arrowNavigation` is on — let the arrow keys cycle the dialog's buttons so
 * Enter activates the selected action.
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  onClose?: () => void,
  options: FocusTrapOptions = {},
): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const root = ref.current;
    if (!root) {
      return;
    }
    const doc = root.ownerDocument;
    const previous =
      doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    const focusables = () =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
    const actions = () =>
      Array.from(root.querySelectorAll<HTMLElement>("button:not([disabled])"));
    // A control with autoFocus (usually the safe Cancel/Keep editing action)
    // is focused during commit, before this effect runs. Keep it.
    const focusedOnMount = doc.activeElement;
    if (focusedOnMount === null || !root.contains(focusedOnMount)) {
      focusables()[0]?.focus();
    }

    /**
     * A closing context menu restores focus to its trigger one frame later.
     * While the dialog is open, focus belongs to it, not to whatever the
     * window behind it decides to focus.
     */
    const containFocus = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target !== null) {
        if (root.contains(target)) {
          return;
        }
        const otherModal = target.closest('[role="dialog"][aria-modal="true"]');
        if (otherModal !== null && otherModal !== root) {
          return;
        }
      }
      focusables()[0]?.focus();
    };

    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (
        optionsRef.current.arrowNavigation &&
        ARROW_KEYS.has(event.key) &&
        !(event.target instanceof Element && event.target.closest(EDITABLE))
      ) {
        const items = actions();
        if (items.length === 0) {
          return;
        }
        const active = doc.activeElement;
        const index =
          active instanceof HTMLElement ? items.indexOf(active) : -1;
        const backward =
          event.key === "ArrowLeft" || event.key === "ArrowUp";
        const delta = backward ? -1 : 1;
        const next =
          index < 0 ? 0 : (index + delta + items.length) % items.length;
        event.preventDefault();
        event.stopPropagation();
        items[next]?.focus();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const items = focusables();
      if (items.length === 0) {
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        return;
      }
      if (event.shiftKey && doc.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && doc.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    doc.addEventListener("focusin", containFocus);
    root.addEventListener("keydown", handle);
    return () => {
      doc.removeEventListener("focusin", containFocus);
      root.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, [ref]);
}

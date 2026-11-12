/**
 * One Escape closes a preview window, and only that window.
 *
 * The listener lives on the owning document (not the module's global document)
 * so detached panes work, and runs in the capture phase so a child editor
 * cannot swallow the key. It only reacts while focus or the key event is
 * inside the preview's scope, which keeps an overlay in another pane from
 * closing. The keypress is consumed while the preview closes; later Escapes
 * follow the host's normal behavior.
 */

import { useEffect, type RefObject } from "react";

import { ownerWindowOf } from "./portalTarget";

export function useEscapeToClose(
  active: boolean,
  onClose: () => void,
  container?: HTMLElement | null,
  scopeRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    const win = ownerWindowOf(container ?? scopeRef?.current ?? null);
    const doc = win.document;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        event.defaultPrevented
      ) {
        return;
      }
      const scope = scopeRef?.current ?? container ?? null;
      const target = event.target as Node | null;
      const activeElement = doc.activeElement;
      const inside =
        scope !== null &&
        ((target !== null && scope.contains(target)) ||
          (activeElement !== null && scope.contains(activeElement)));
      if (!inside) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, [active, container, onClose, scopeRef]);
}

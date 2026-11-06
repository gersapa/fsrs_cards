/**
 * Detached panes (ADR 0038) move a panel's DOM into a Dockview popout window.
 * Anything rendered with `document` / `window` / `document.body` then lands in
 * the opener window instead of the pane's window. These helpers resolve the
 * owning document and window from an element inside the pane, so overlays stay
 * in the same window as the panel that opened them.
 */

export function ownerDocumentOf(element: Element | null | undefined): Document {
  if (element?.ownerDocument) {
    return element.ownerDocument;
  }
  if (typeof document !== "undefined") {
    return document;
  }
  throw new Error("No document available");
}

export function ownerWindowOf(element: Element | null | undefined): Window {
  const doc = ownerDocumentOf(element);
  return doc.defaultView ?? (window as Window);
}

/** The body to portal into: the owning document's body, never another window's. */
export function portalTargetOf(element: Element | null | undefined): Element {
  return ownerDocumentOf(element).body;
}

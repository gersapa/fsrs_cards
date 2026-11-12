/**
 * One temporary hover preview may exist at a time across every panel instance
 * (Browse split panes, detached windows) and across the Browse and Quick Search
 * panels. Each preview owner claims the slot before painting and clears its own
 * state as soon as another owner claims. Releasing is a no-op unless the caller
 * is still the current owner, so a stale cleanup can never remove a newer
 * preview.
 */

export type HoverPreviewOwner = symbol;

let current: HoverPreviewOwner | null = null;
const listeners = new Set<(owner: HoverPreviewOwner | null) => void>();

export function createHoverPreviewOwner(): HoverPreviewOwner {
  return Symbol("hover-preview");
}

export function claimHoverPreviewOwner(owner: HoverPreviewOwner): void {
  if (current === owner) {
    return;
  }
  current = owner;
  for (const listener of [...listeners]) {
    listener(owner);
  }
}

/** Whether this owner currently holds the single-preview slot. */
export function isHoverPreviewOwner(owner: HoverPreviewOwner): boolean {
  return current === owner;
}

export function releaseHoverPreviewOwner(owner: HoverPreviewOwner): void {
  if (current !== owner) {
    return;
  }
  current = null;
  for (const listener of [...listeners]) {
    listener(null);
  }
}

export function subscribeHoverPreviewOwner(
  listener: (owner: HoverPreviewOwner | null) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

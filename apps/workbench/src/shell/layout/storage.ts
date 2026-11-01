import type { Layout } from "./schema";

const STORAGE_KEY = "fsrs-cards.workspace.layout.v1";

export function loadLayout(): unknown | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function saveLayout(layout: Layout): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Blocked or full storage must not break the workbench.
  }
}

export function clearLayout(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export { STORAGE_KEY };

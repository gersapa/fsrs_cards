/**
 * A one-shot request to open Settings on a category and optional section.
 *
 * A shell banner can ask for Settings even when the pane was closed. The value
 * is transient, never persisted, and consumed on mount or by the already-open
 * Settings panel.
 */

export interface SettingsTarget {
  category: string;
  section?: string;
}

let pendingTarget: SettingsTarget | null = null;

export function setPendingSettingsTarget(target: SettingsTarget): void {
  pendingTarget = { ...target };
}

export function takePendingSettingsTarget(): SettingsTarget | null {
  const target = pendingTarget;
  pendingTarget = null;
  return target;
}

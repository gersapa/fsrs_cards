import type { ProfileSummary, ProfilesList } from "../../platform";

export function validateProfileName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) {
    return "Enter a profile name.";
  }
  if (trimmed.length > 200) {
    return "Profile names can be at most 200 characters.";
  }
  // Match the Rust registry: no control characters.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return "Profile names cannot contain control characters.";
  }
  return null;
}

/** Active profile first, then most recently used, then name. */
export function sortProfiles(list: ProfilesList): ProfileSummary[] {
  return [...list.profiles].sort((left, right) => {
    if (left.active !== right.active) {
      return left.active ? -1 : 1;
    }
    if (left.lastUsedAt !== right.lastUsedAt) {
      return right.lastUsedAt - left.lastUsedAt;
    }
    return left.name.localeCompare(right.name, undefined, {
      sensitivity: "base",
    });
  });
}

export function profileInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/** A stable, readable avatar colour for a profile id. */
export function profileAvatarColor(id: string): string {
  let hash = 0;
  for (const character of id) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return `hsl(${hash % 360} 42% 42%)`;
}

export function formatLastUsed(lastUsedAt: number): string {
  if (!lastUsedAt) {
    return "Never used";
  }
  const date = new Date(lastUsedAt * 1000);
  if (Number.isNaN(date.getTime())) {
    return "Never used";
  }
  return `Last used ${date.toLocaleDateString()}`;
}

export function profileSwitchWarning(
  profile: ProfileSummary,
  hasDirtyEditors = false,
): string {
  if (hasDirtyEditors) {
    return `Switching to “${profile.name}” restarts the library backend and reloads the workbench. Unsaved editor changes will be discarded, and an in-progress review will be paused first.`;
  }
  return `Switching to “${profile.name}” restarts the library backend and reloads the workbench. An in-progress review will be paused first.`;
}

export function profileDeleteWarning(
  profile: ProfileSummary,
  isLast = false,
): string {
  const warning = `Delete “${profile.name}”? A final backup is written to the profile archive folder first. Backups stored inside the profile folder are then removed; external backups remain.`;
  return isLast
    ? `${warning} This is the last profile, so a new empty Default profile is created and opened.`
    : warning;
}

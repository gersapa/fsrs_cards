import { FsrsCardsApiError } from "@fsrs-cards/api-client";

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

/** Active profile first, then case-insensitive A–Z with numeric-aware ordering. */
export function sortProfiles(list: ProfilesList): ProfileSummary[] {
  return [...list.profiles].sort((left, right) => {
    if (left.active !== right.active) {
      return left.active ? -1 : 1;
    }
    const byName = left.name.localeCompare(right.name, undefined, {
      sensitivity: "base",
      numeric: true,
    });
    return byName !== 0 ? byName : left.id.localeCompare(right.id);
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
  profile: Pick<ProfileSummary, "name">,
  isLast = false,
): string {
  const warning = `Delete “${profile.name}”? A final backup is written to the profile archive folder first. Backups stored inside the profile folder are then removed; external backups remain.`;
  return isLast
    ? `${warning} This is the last profile, so a new empty Default profile is created and opened.`
    : warning;
}

export function profileEraseWarning(profileName: string): string {
  return `Erasing “${profileName}” removes this profile and the backups stored inside its folder. Backups in an external or shared folder are the only recovery. If this is the last profile, a new empty Default profile is created and opened.`;
}

export function profileRemoveWarning(profileName: string): string {
  return `Remove “${profileName}” from the list? Its folder is missing, so no data is deleted.`;
}

/** Surrounding whitespace is ignored; case and internal characters must match. */
export function isExactProfileName(typed: string, expected: string): boolean {
  return typed.trim() === expected;
}

export function profileConfirmNameProblem(
  typed: string,
  expected: string,
  action: "delete" | "erase",
): string | null {
  return isExactProfileName(typed, expected)
    ? null
    : `Type the profile name exactly to ${action} it.`;
}

export function profilePasswordProblem(
  password: string,
  minimum: number,
): string | null {
  return password.length < minimum
    ? `Passwords must be at least ${minimum} characters.`
    : null;
}

export function profileCurrentPasswordProblem(
  value: string,
  required: boolean,
): string | null {
  return required && value.length === 0
    ? "Enter the current password."
    : null;
}

export function profileErrorText(error: unknown): string {
  if (error instanceof FsrsCardsApiError) {
    return error.status >= 500
      ? "Something went wrong. Try again."
      : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

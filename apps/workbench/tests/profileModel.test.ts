import { describe, expect, it } from "vitest";

import type { ProfileSummary, ProfilesList } from "../src/platform";
import {
  formatLastUsed,
  profileAvatarColor,
  profileDeleteWarning,
  profileInitials,
  profileSwitchWarning,
  sortProfiles,
  validateProfileName,
} from "../src/shell/profile/profileModel";

function profile(
  id: string,
  name: string,
  overrides: Partial<ProfileSummary> = {},
): ProfileSummary {
  return {
    id,
    name,
    active: false,
    locked: false,
    missing: false,
    legacyDefault: false,
    lastUsedAt: 1,
    ...overrides,
  };
}

function list(profiles: ProfileSummary[]): ProfilesList {
  return {
    activeProfileId: profiles.find((entry) => entry.active)?.id ?? null,
    profiles,
  };
}

describe("validateProfileName", () => {
  it("requires a non-empty name", () => {
    expect(validateProfileName("   ")).toBe("Enter a profile name.");
  });

  it("rejects control characters", () => {
    expect(validateProfileName("Ana\u0000")).toBe(
      "Profile names cannot contain control characters.",
    );
  });

  it("accepts a normal name", () => {
    expect(validateProfileName("  Ana  ")).toBeNull();
  });
});

describe("sortProfiles", () => {
  it("puts the active profile first and sorts the rest by name", () => {
    const sorted = sortProfiles(
      list([
        profile("c", "Zoe"),
        profile("b", "ana"),
        profile("a", "Beta", { active: true }),
      ]),
    );
    expect(sorted.map((entry) => entry.name)).toEqual(["Beta", "ana", "Zoe"]);
  });

  it("orders the non-active profiles by most recent use", () => {
    const sorted = sortProfiles(
      list([
        profile("a", "Older", { lastUsedAt: 10 }),
        profile("b", "Newer", { lastUsedAt: 30 }),
        profile("c", "Current", { active: true, lastUsedAt: 20 }),
      ]),
    );
    expect(sorted.map((entry) => entry.name)).toEqual([
      "Current",
      "Newer",
      "Older",
    ]);
  });
});

describe("profile avatars", () => {
  it("uses the first and last initials", () => {
    expect(profileInitials("Alice")).toBe("A");
    expect(profileInitials("Ana Maria Silva")).toBe("AS");
    expect(profileInitials("   ")).toBe("?");
  });

  it("returns a stable colour for the same id", () => {
    expect(profileAvatarColor("profile-1")).toBe(
      profileAvatarColor("profile-1"),
    );
    expect(profileAvatarColor("profile-1")).toMatch(/^hsl\(/);
  });
});

describe("formatLastUsed", () => {
  it("handles a missing timestamp", () => {
    expect(formatLastUsed(0)).toBe("Never used");
  });

  it("formats a Unix timestamp", () => {
    expect(formatLastUsed(1_700_000_000)).toMatch(/^Last used /);
  });
});

describe("profileSwitchWarning", () => {
  it("mentions unsaved editor changes when there are dirty editors", () => {
    expect(profileSwitchWarning(profile("a", "Ana"), true)).toContain(
      "Unsaved editor changes",
    );
  });

  it("always explains the backend restart and review pause", () => {
    const warning = profileSwitchWarning(profile("a", "Ana"));
    expect(warning).toContain("restarts the library backend");
    expect(warning).toContain("reloads the workbench");
    expect(warning).toContain("review will be paused");
  });
});

describe("profileDeleteWarning", () => {
  it("explains the final backup and the profile-local loss", () => {
    const warning = profileDeleteWarning(profile("a", "Ana"));
    expect(warning).toContain("final backup");
    expect(warning).toContain("Backups stored inside the profile");
    expect(warning).toContain("external backups remain");
    expect(warning).not.toContain("last profile");
  });

  it("warns that the last profile is replaced by a new Default", () => {
    const warning = profileDeleteWarning(profile("a", "Ana"), true);
    expect(warning).toContain("last profile");
    expect(warning).toContain("new empty Default profile");
  });
});

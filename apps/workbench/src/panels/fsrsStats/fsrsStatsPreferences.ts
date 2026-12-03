import { profileStorage } from "../../shell/profileStorage";

export type FsrsStatsRange = "1m" | "1y" | "all";
export type FsrsStatsScope = "preset" | "collection";

export interface FsrsStatsPreferences {
  scope: FsrsStatsScope;
  presetId: string | null;
  range: FsrsStatsRange;
}

export const FSRS_STATS_STORAGE = "fsrs-cards.fsrs-stats.v1";

const RANGES: readonly FsrsStatsRange[] = ["1m", "1y", "all"];
const SCOPES: readonly FsrsStatsScope[] = ["preset", "collection"];
const DEFAULTS: FsrsStatsPreferences = {
  scope: "preset",
  presetId: null,
  range: "1m",
};

export function loadFsrsStatsPreferences(): FsrsStatsPreferences {
  try {
    const raw = profileStorage()?.getItem(FSRS_STATS_STORAGE);
    if (!raw) {
      return { ...DEFAULTS };
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { ...DEFAULTS };
    }
    const record = parsed as Record<string, unknown>;
    return {
      scope: SCOPES.includes(record.scope as FsrsStatsScope)
        ? (record.scope as FsrsStatsScope)
        : DEFAULTS.scope,
      presetId:
        typeof record.presetId === "string" ? record.presetId : null,
      range: RANGES.includes(record.range as FsrsStatsRange)
        ? (record.range as FsrsStatsRange)
        : DEFAULTS.range,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveFsrsStatsPreferences(prefs: FsrsStatsPreferences): void {
  try {
    profileStorage()?.setItem(FSRS_STATS_STORAGE, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable; the window still works with local state.
  }
}

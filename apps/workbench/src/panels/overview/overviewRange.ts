/**
 * The Overview's review-history window.
 *
 * The panel opens on the bounded "recent" window (the last 12 months) and only
 * loads the full history when the user explicitly asks for it. Keeping the
 * choice in one small module makes the default and the toggle testable without
 * rendering the panel.
 */
export type OverviewTimeRange = "recent" | "all";

export const DEFAULT_OVERVIEW_TIME_RANGE: OverviewTimeRange = "recent";

/** Total time is unfiltered only when the all-time window is selected. */
export function overviewAllTimeParam(range: OverviewTimeRange): boolean {
  return range === "all";
}

/** A new scope always returns to the bounded default. */
export function defaultOverviewTimeRange(): OverviewTimeRange {
  return DEFAULT_OVERVIEW_TIME_RANGE;
}

export function toggleOverviewTimeRange(
  range: OverviewTimeRange,
): OverviewTimeRange {
  return range === "all" ? "recent" : "all";
}

export function overviewTimeRangeLabel(
  range: OverviewTimeRange,
  pending: boolean,
): string {
  if (pending) {
    return "Loading…";
  }
  return range === "all" ? "Show last 12 months" : "Load all time";
}

/** The Total-time label names the window currently loaded. */
export function overviewTotalLabel(range: OverviewTimeRange): string {
  return range === "all" ? "Total (all time)" : "Total (12 mo)";
}

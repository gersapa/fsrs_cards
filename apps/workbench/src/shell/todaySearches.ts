/**
 * The Browse sidebar's Today buckets, shared with the Decks sidebar.
 *
 * The due buckets partition active study cards by due study day: All due is
 * exactly Due today plus Overdue. Added, Edited, and Studied query and count
 * today and the previous study day, so their tooltip states the two-day window.
 */

/** Active cards scheduled before tomorrow, used by the due buckets. */
const ACTIVE_DUE = "-is:new -is:suspended -is:buried";

export interface TodaySearch {
  label: string;
  query: string;
  countKey: string;
  /** Explanatory tooltip for a bucket whose label is not self-explanatory. */
  hint?: string;
  /** Count and query cover today and the previous study day, so the row says so. */
  countWindow?: boolean;
  /** Legend dot; the three due buckets share the light-red Due color. */
  dot?: string;
}

export const TODAY_SEARCHES: readonly TodaySearch[] = [
  {
    label: "All due",
    query: `prop:due<=0 ${ACTIVE_DUE}`,
    countKey: "all_due",
    hint: "Due today + overdue",
    dot: "var(--state-due)",
  },
  {
    label: "Due today",
    query: `prop:due=0 ${ACTIVE_DUE}`,
    countKey: "due_today",
    dot: "var(--state-due)",
  },
  {
    label: "Overdue",
    query: `prop:due<0 ${ACTIVE_DUE}`,
    countKey: "overdue",
    dot: "var(--state-due)",
  },
  { label: "Added", query: "added:2", countKey: "added", countWindow: true },
  {
    label: "Edited",
    query: "edited:2",
    countKey: "edited",
    countWindow: true,
  },
  {
    label: "Studied",
    query: "rated:2",
    countKey: "studied",
    countWindow: true,
  },
];

/** The two-study-day count note shared by Added, Edited, and Studied. */
export const TODAY_COUNT_WINDOW_HINT =
  "Added, Edited, and Studied cover today and the previous study day.";

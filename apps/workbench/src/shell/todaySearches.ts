/**
 * The Browse sidebar's Today buckets, shared with the Decks sidebar.
 *
 * The backend counts these over today and the previous study day, so labels
 * read as "today" while the tooltip states the two-day window.
 */

export interface TodaySearch {
  label: string;
  query: string;
  countKey: string;
}

export const TODAY_SEARCHES: readonly TodaySearch[] = [
  { label: "Due", query: "is:due", countKey: "due" },
  { label: "Added", query: "added:1", countKey: "added" },
  { label: "Edited", query: "edited:1", countKey: "edited" },
  { label: "Studied", query: "rated:1", countKey: "studied" },
  { label: "Overdue", query: "prop:due<0", countKey: "overdue" },
];

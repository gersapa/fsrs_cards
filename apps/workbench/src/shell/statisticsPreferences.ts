/**
 * Which graphs appear in the Graphics Statistics window.
 *
 * The choice is a per-browser/profile preference, like the Browse column
 * toggles. Settings edits it and the statistics window listens for the event.
 */

import { profileStorage } from "./profileStorage";

export const STATISTICS_GRAPH_IDS = [
  "today",
  "future-due",
  "calendar",
  "reviews",
  "card-counts",
  "review-intervals",
  "card-stability",
  "card-difficulty",
  "card-retrievability",
  "retention",
  "hourly-breakdown",
  "answer-buttons",
  "added",
] as const;

export type StatisticsGraphId = (typeof STATISTICS_GRAPH_IDS)[number];

export const STATISTICS_GRAPH_LABELS: Record<StatisticsGraphId, string> = {
  today: "Today",
  "future-due": "Future Due",
  calendar: "Calendar",
  reviews: "Reviews",
  "card-counts": "Card Counts",
  "review-intervals": "Review Intervals",
  "card-stability": "Card Stability",
  "card-difficulty": "Card Difficulty",
  "card-retrievability": "Card Retrievability",
  retention: "Retention",
  "hourly-breakdown": "Hourly Breakdown",
  "answer-buttons": "Answer Buttons",
  added: "Added",
};

export const STATISTICS_VISIBILITY_STORAGE =
  "fsrs-cards.statistics.visible-graphs.v1";

export function loadStatisticsVisibility(): Set<StatisticsGraphId> {
  try {
    const raw = profileStorage()?.getItem(
      STATISTICS_VISIBILITY_STORAGE,
    );
    if (!raw) {
      return new Set(STATISTICS_GRAPH_IDS);
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return new Set(STATISTICS_GRAPH_IDS);
    }
    const valid = parsed.filter(
      (value): value is StatisticsGraphId =>
        typeof value === "string" &&
        (STATISTICS_GRAPH_IDS as readonly string[]).includes(value),
    );
    return new Set(valid);
  } catch {
    return new Set(STATISTICS_GRAPH_IDS);
  }
}

export function saveStatisticsVisibility(
  visible: Iterable<StatisticsGraphId>,
): void {
  try {
    profileStorage()?.setItem(
      STATISTICS_VISIBILITY_STORAGE,
      JSON.stringify([...visible]),
    );
  } catch {
    // Storage can be unavailable; the default (everything visible) still works.
  }
}

export type StatisticsTabId =
  | "calendar"
  | "workload"
  | "collection"
  | "retention"
  | "memory"
  | "habits";

export interface StatisticsTabDefinition {
  id: StatisticsTabId;
  title: string;
  description: string;
  graphIds: readonly StatisticsGraphId[];
}

/**
 * The window is split into focused tabs so one screen never shows every graph.
 * The order follows the learner-facing questions: when did I study, what is
 * happening today/next, what does my collection look like, how well am I
 * retaining, what do the cards' memory states say, and finally review habits.
 */
export const STATISTICS_TABS: readonly StatisticsTabDefinition[] = [
  {
    id: "calendar",
    title: "Calendar",
    description: "Review activity across the year.",
    graphIds: ["calendar"],
  },
  {
    id: "workload",
    title: "Workload",
    description: "What you studied today, what you added, and what is due next.",
    graphIds: ["today", "added", "future-due"],
  },
  {
    id: "collection",
    title: "Collection",
    description: "Card composition and the volume of reviews answered.",
    graphIds: ["card-counts", "reviews"],
  },
  {
    id: "retention",
    title: "Retention",
    description: "Pass rate and the intervals at which cards return.",
    graphIds: ["retention", "review-intervals"],
  },
  {
    id: "memory",
    title: "Card Memory",
    description: "The FSRS characteristics of each card: stability, difficulty, and retrievability.",
    graphIds: ["card-stability", "card-difficulty", "card-retrievability"],
  },
  {
    id: "habits",
    title: "Review Habits",
    description: "When you study and how you answer — supporting detail rather than headline results.",
    graphIds: ["hourly-breakdown", "answer-buttons"],
  },
];

export const STATISTICS_ACTIVE_TAB_STORAGE =
  "fsrs-cards.statistics.active-tab.v1";
export const STATISTICS_ORDER_STORAGE = "fsrs-cards.statistics.graph-order.v1";

export type StatisticsGraphOrder = Record<
  StatisticsTabId,
  StatisticsGraphId[]
>;

export function defaultStatisticsOrder(): StatisticsGraphOrder {
  return Object.fromEntries(
    STATISTICS_TABS.map((tab) => [tab.id, [...tab.graphIds]]),
  ) as StatisticsGraphOrder;
}

function isTabId(value: string): value is StatisticsTabId {
  return STATISTICS_TABS.some((tab) => tab.id === value);
}

export function loadActiveStatisticsTab(): StatisticsTabId {
  try {
    const raw = profileStorage()?.getItem(
      STATISTICS_ACTIVE_TAB_STORAGE,
    );
    if (raw && isTabId(raw)) {
      return raw;
    }
  } catch {
    // Fall through to the first tab.
  }
  return STATISTICS_TABS[0]?.id ?? "calendar";
}

export function saveActiveStatisticsTab(tab: StatisticsTabId): void {
  try {
    profileStorage()?.setItem(STATISTICS_ACTIVE_TAB_STORAGE, tab);
  } catch {
    // Storage can be unavailable; the choice simply is not remembered.
  }
}

export function loadStatisticsOrder(): StatisticsGraphOrder {
  const fallback = defaultStatisticsOrder();
  try {
    const raw = profileStorage()?.getItem(STATISTICS_ORDER_STORAGE);
    if (!raw) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return fallback;
    }
    const stored = parsed as Record<string, unknown>;
    const result = defaultStatisticsOrder();
    for (const tab of STATISTICS_TABS) {
      const entry = stored[tab.id];
      if (!Array.isArray(entry)) {
        continue;
      }
      const seen = new Set<StatisticsGraphId>();
      const valid: StatisticsGraphId[] = [];
      for (const value of entry) {
        if (
          typeof value !== "string" ||
          !(tab.graphIds as readonly string[]).includes(value) ||
          seen.has(value as StatisticsGraphId)
        ) {
          continue;
        }
        seen.add(value as StatisticsGraphId);
        valid.push(value as StatisticsGraphId);
      }
      for (const graphId of tab.graphIds) {
        if (!seen.has(graphId)) {
          valid.push(graphId);
        }
      }
      result[tab.id] = valid;
    }
    return result;
  } catch {
    return fallback;
  }
}

export function saveStatisticsOrder(order: StatisticsGraphOrder): void {
  try {
    profileStorage()?.setItem(
      STATISTICS_ORDER_STORAGE,
      JSON.stringify(order),
    );
  } catch {
    // Storage can be unavailable; the default order still applies.
  }
}

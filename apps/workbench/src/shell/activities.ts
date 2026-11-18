import type { ActivityId } from "./layout/schema";
import type { PanelType } from "./types";

/** Activities that also open/focus a dockview panel when selected. */
export const ACTIVITY_PANEL: Partial<Record<ActivityId, PanelType>> = {
  home: "welcome",
  browse: "browse",
  decks: "overview",
  review: "review",
  statistics: "statistics",
  graphics: "graphics-statistics",
  planner: "planner",
  simulation: "simulation",
  noteTypes: "note-types",
  recycleBin: "recycle-bin",
};

/** Headings used by the contextual sidebar. */
export const ACTIVITY_TITLE: Record<ActivityId, string> = {
  home: "Workspace",
  browse: "Browse",
  decks: "Decks",
  review: "Review",
  statistics: "Statistics",
  graphics: "Graphics statistics",
  planner: "Planner",
  simulation: "Simulation",
  noteTypes: "Note types",
  recycleBin: "Recycle Bin",
};

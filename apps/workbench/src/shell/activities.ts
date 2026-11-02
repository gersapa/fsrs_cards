import type { ActivityId } from "./layout/schema";
import type { PanelType } from "./types";

/** Activities that also open/focus a dockview panel when selected. */
export const ACTIVITY_PANEL: Partial<Record<ActivityId, PanelType>> = {
  home: "welcome",
  library: "notes",
  browse: "browse",
  review: "review",
  statistics: "statistics",
  planner: "planner",
  noteTypes: "note-types",
};

/** Headings used by the contextual sidebar. */
export const ACTIVITY_TITLE: Record<ActivityId, string> = {
  home: "Workspace",
  library: "Library",
  browse: "Browse",
  decks: "Decks",
  review: "Review",
  statistics: "Statistics",
  planner: "Planner",
  noteTypes: "Note types",
};

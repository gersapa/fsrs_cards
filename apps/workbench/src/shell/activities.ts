import type { ActivityId } from "./layout/schema";
import type { PanelType } from "./types";

/** Activities that also open/focus a dockview panel when selected. */
export interface ActivityWindow {
  readonly type: PanelType;
  readonly label: string;
}

export const ACTIVITY_PANEL: Partial<Record<ActivityId, PanelType>> = {
  home: "welcome",
  browse: "browse",
  decks: "overview",
  review: "review",
  statistics: "statistics",
  graphics: "graphics-statistics",
  simulation: "simulation",
  exam: "revision-simulator",
  noteTypes: "note-types",
  recycleBin: "recycle-bin",
};

/**
 * Activities that expose more than one window. The contextual sidebar lists
 * these instead of the generic single-panel action; `ACTIVITY_PANEL` still
 * names the window opened by default.
 */
export const ACTIVITY_WINDOWS: Partial<
  Record<ActivityId, readonly ActivityWindow[]>
> = {
  exam: [
    { type: "revision-simulator", label: "Revision Simulator" },
    { type: "revision-scheduler", label: "Revision Scheduler" },
  ],
};

/** Headings used by the contextual sidebar. */
export const ACTIVITY_TITLE: Record<ActivityId, string> = {
  home: "Workspace",
  browse: "Browse",
  decks: "Decks",
  review: "Review",
  statistics: "Statistics",
  graphics: "Graphics statistics",
  simulation: "Simulation",
  exam: "Exam",
  noteTypes: "Note types",
  documents: "Documents",
  recycleBin: "Recycle Bin",
};

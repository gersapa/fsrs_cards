import { lazyPanel } from "./lazyPanel";
import {
  PANEL_TYPES,
  type PanelDefinition,
  type PanelInstance,
  type PanelType,
} from "./types";

/**
 * Panels are loaded on demand: a workspace usually shows a handful of the 20
 * panel types, and importing every heavy panel (Browse, NoteEditor,
 * Statistics) up front dominated the initial bundle. The registry still
 * exposes a module-level component function per type, so consumers and the
 * registry test keep the same contract.
 */
export const PANEL_REGISTRY: Record<PanelType, PanelDefinition> = {
  welcome: {
    type: "welcome",
    title: "Welcome",
    defaultConfig: { kind: "welcome" },
    component: lazyPanel(() =>
      import("../panels/welcome/WelcomePanel").then((module) => ({
        default: module.WelcomePanel,
      })),
    ),
  },
  notes: {
    type: "notes",
    title: "Notes",
    defaultConfig: { kind: "notes" },
    component: lazyPanel(() =>
      import("../panels/notes/NotesPanel").then((module) => ({
        default: module.NotesPanel,
      })),
    ),
  },
  browser: {
    type: "browser",
    title: "Start Session",
    defaultConfig: { kind: "browser" },
    component: lazyPanel(() =>
      import("../panels/browser/BrowserPanel").then((module) => ({
        default: module.BrowserPanel,
      })),
    ),
  },
  browse: {
    type: "browse",
    title: "Browse",
    defaultConfig: { kind: "browse" },
    component: lazyPanel(() =>
      import("../panels/browse/BrowsePanel").then((module) => ({
        default: module.BrowsePanel,
      })),
    ),
  },
  review: {
    type: "review",
    title: "Review",
    defaultConfig: { kind: "review" },
    component: lazyPanel(() =>
      import("../panels/review/ReviewPanel").then((module) => ({
        default: module.ReviewPanel,
      })),
    ),
  },
  history: {
    type: "history",
    title: "Session History",
    defaultConfig: { kind: "history" },
    component: lazyPanel(() =>
      import("../panels/history/HistoryPanel").then((module) => ({
        default: module.HistoryPanel,
      })),
    ),
  },
  statistics: {
    type: "statistics",
    title: "Statistics",
    defaultConfig: { kind: "statistics" },
    component: lazyPanel(() =>
      import("../panels/statistics/StatisticsPanel").then((module) => ({
        default: module.StatisticsPanel,
      })),
    ),
  },
  "graphics-statistics": {
    type: "graphics-statistics",
    title: "Graphics Statistics",
    defaultConfig: { kind: "graphics-statistics" },
    component: lazyPanel(() =>
      import("../panels/graphicsStatistics/GraphicsStatisticsPanel").then(
        (module) => ({ default: module.GraphicsStatisticsPanel }),
      ),
    ),
  },
  settings: {
    type: "settings",
    title: "Settings",
    defaultConfig: { kind: "settings" },
    component: lazyPanel(() =>
      import("../panels/settings/SettingsPanel").then((module) => ({
        default: module.SettingsPanel,
      })),
    ),
  },
  weighted: {
    type: "weighted",
    title: "Weighted Review",
    defaultConfig: { kind: "weighted" },
    component: lazyPanel(() =>
      import("../panels/weighted/WeightedPanel").then((module) => ({
        default: module.WeightedPanel,
      })),
    ),
  },
  planner: {
    type: "planner",
    title: "Planner",
    defaultConfig: { kind: "planner" },
    component: lazyPanel(() =>
      import("../panels/planner/PlannerPanel").then((module) => ({
        default: module.PlannerPanel,
      })),
    ),
  },
  "note-types": {
    type: "note-types",
    title: "Note Types",
    defaultConfig: { kind: "note-types" },
    component: lazyPanel(() =>
      import("../panels/noteTypes/NoteTypesPanel").then((module) => ({
        default: module.NoteTypesPanel,
      })),
    ),
  },
  transfer: {
    type: "transfer",
    title: "Import / Export",
    defaultConfig: { kind: "transfer" },
    component: lazyPanel(() =>
      import("../panels/transfer/TransferPanel").then((module) => ({
        default: module.TransferPanel,
      })),
    ),
  },
  "deck-summary": {
    type: "deck-summary",
    title: "Deck Summary",
    defaultConfig: { kind: "deck-summary" },
    component: lazyPanel(() =>
      import("../panels/deckSummary/DeckSummaryPanel").then((module) => ({
        default: module.DeckSummaryPanel,
      })),
    ),
  },
  "deck-options": {
    type: "deck-options",
    title: "Deck Options",
    defaultConfig: { kind: "deck-options" },
    component: lazyPanel(() =>
      import("../panels/deckOptions/DeckOptionsPanel").then((module) => ({
        default: module.DeckOptionsPanel,
      })),
    ),
  },
  overview: {
    type: "overview",
    title: "Overview",
    defaultConfig: { kind: "overview" },
    component: lazyPanel(() =>
      import("../panels/overview/OverviewPanel").then((module) => ({
        default: module.OverviewPanel,
      })),
    ),
  },
  "assistant-inbox": {
    type: "assistant-inbox",
    title: "AI Inbox",
    defaultConfig: { kind: "assistant-inbox" },
    component: lazyPanel(() =>
      import("../panels/assistantInbox/AssistantInboxPanel").then((module) => ({
        default: module.AssistantInboxPanel,
      })),
    ),
  },
  "related-notes": {
    type: "related-notes",
    title: "Related Notes",
    defaultConfig: { kind: "related-notes" },
    component: lazyPanel(() =>
      import("../panels/related/RelatedNotesPanel").then((module) => ({
        default: module.RelatedNotesPanel,
      })),
    ),
  },
  "quick-search": {
    type: "quick-search",
    title: "Quick Search",
    defaultConfig: { kind: "quick-search" },
    component: lazyPanel(() =>
      import("../panels/quickSearch/QuickSearchPanel").then((module) => ({
        default: module.QuickSearchPanel,
      })),
    ),
  },
  media: {
    type: "media",
    title: "Media Library",
    defaultConfig: { kind: "media" },
    component: lazyPanel(() =>
      import("../panels/media/MediaPanel").then((module) => ({
        default: module.MediaPanel,
      })),
    ),
  },
  simulation: {
    type: "simulation",
    title: "Simulation",
    defaultConfig: { kind: "simulation" },
    component: lazyPanel(() =>
      import("../panels/simulation/SimulationPanel").then((module) => ({
        default: module.SimulationPanel,
      })),
    ),
  },
};

export interface CreatePanelOptions {
  id?: string;
  title?: string;
  config?: PanelInstance["config"];
}

export function createPanelInstance(
  type: PanelType,
  options: CreatePanelOptions = {},
): PanelInstance {
  const definition = PANEL_REGISTRY[type];
  return {
    id: options.id ?? crypto.randomUUID(),
    type,
    title: options.title ?? definition.title,
    config: options.config ?? definition.defaultConfig,
  } as PanelInstance;
}

export function isPanelType(value: string): value is PanelType {
  return (PANEL_TYPES as readonly string[]).includes(value);
}

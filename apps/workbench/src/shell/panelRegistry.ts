import { AssistantInboxPanel } from "../panels/assistantInbox/AssistantInboxPanel";
import { BrowsePanel } from "../panels/browse/BrowsePanel";
import { BrowserPanel } from "../panels/browser/BrowserPanel";
import { DeckOptionsPanel } from "../panels/deckOptions/DeckOptionsPanel";
import { DeckSummaryPanel } from "../panels/deckSummary/DeckSummaryPanel";
import { HistoryPanel } from "../panels/history/HistoryPanel";
import { NoteTypesPanel } from "../panels/noteTypes/NoteTypesPanel";
import { NotesPanel } from "../panels/notes/NotesPanel";
import { OverviewPanel } from "../panels/overview/OverviewPanel";
import { QuickSearchPanel } from "../panels/quickSearch/QuickSearchPanel";
import { RelatedNotesPanel } from "../panels/related/RelatedNotesPanel";
import { PlannerPanel } from "../panels/planner/PlannerPanel";
import { ReviewPanel } from "../panels/review/ReviewPanel";
import { SettingsPanel } from "../panels/settings/SettingsPanel";
import { GraphicsStatisticsPanel } from "../panels/graphicsStatistics/GraphicsStatisticsPanel";
import { StatisticsPanel } from "../panels/statistics/StatisticsPanel";
import { TransferPanel } from "../panels/transfer/TransferPanel";
import { WeightedPanel } from "../panels/weighted/WeightedPanel";
import { WelcomePanel } from "../panels/welcome/WelcomePanel";
import {
  PANEL_TYPES,
  type PanelDefinition,
  type PanelInstance,
  type PanelType,
} from "./types";

export const PANEL_REGISTRY: Record<PanelType, PanelDefinition> = {
  welcome: {
    type: "welcome",
    title: "Welcome",
    defaultConfig: { kind: "welcome" },
    component: WelcomePanel,
  },
  notes: {
    type: "notes",
    title: "Notes",
    defaultConfig: { kind: "notes" },
    component: NotesPanel,
  },
  browser: {
    type: "browser",
    title: "Start Session",
    defaultConfig: { kind: "browser" },
    component: BrowserPanel,
  },
  browse: {
    type: "browse",
    title: "Browse",
    defaultConfig: { kind: "browse" },
    component: BrowsePanel,
  },
  review: {
    type: "review",
    title: "Review",
    defaultConfig: { kind: "review" },
    component: ReviewPanel,
  },
  history: {
    type: "history",
    title: "Session History",
    defaultConfig: { kind: "history" },
    component: HistoryPanel,
  },
  statistics: {
    type: "statistics",
    title: "Statistics",
    defaultConfig: { kind: "statistics" },
    component: StatisticsPanel,
  },
  "graphics-statistics": {
    type: "graphics-statistics",
    title: "Graphics Statistics",
    defaultConfig: { kind: "graphics-statistics" },
    component: GraphicsStatisticsPanel,
  },
  settings: {
    type: "settings",
    title: "Settings",
    defaultConfig: { kind: "settings" },
    component: SettingsPanel,
  },
  weighted: {
    type: "weighted",
    title: "Weighted Review",
    defaultConfig: { kind: "weighted" },
    component: WeightedPanel,
  },
  planner: {
    type: "planner",
    title: "Planner",
    defaultConfig: { kind: "planner" },
    component: PlannerPanel,
  },
  "note-types": {
    type: "note-types",
    title: "Note Types",
    defaultConfig: { kind: "note-types" },
    component: NoteTypesPanel,
  },
  transfer: {
    type: "transfer",
    title: "Import / Export",
    defaultConfig: { kind: "transfer" },
    component: TransferPanel,
  },
  "deck-summary": {
    type: "deck-summary",
    title: "Deck Summary",
    defaultConfig: { kind: "deck-summary" },
    component: DeckSummaryPanel,
  },
  "deck-options": {
    type: "deck-options",
    title: "Deck Options",
    defaultConfig: { kind: "deck-options" },
    component: DeckOptionsPanel,
  },
  overview: {
    type: "overview",
    title: "Overview",
    defaultConfig: { kind: "overview" },
    component: OverviewPanel,
  },
  "assistant-inbox": {
    type: "assistant-inbox",
    title: "AI Inbox",
    defaultConfig: { kind: "assistant-inbox" },
    component: AssistantInboxPanel,
  },
  "related-notes": {
    type: "related-notes",
    title: "Related Notes",
    defaultConfig: { kind: "related-notes" },
    component: RelatedNotesPanel,
  },
  "quick-search": {
    type: "quick-search",
    title: "Quick Search",
    defaultConfig: { kind: "quick-search" },
    component: QuickSearchPanel,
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

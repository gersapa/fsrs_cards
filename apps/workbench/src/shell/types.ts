import type { FsrsCardsClient } from "@fsrs-cards/api-client";
import type { ComponentType } from "react";

import type { PlatformAdapter } from "../platform/types";
import type { WorkbenchEventBus } from "./events";

export const PANEL_TYPES = [
  "welcome",
  "notes",
  "browser",
  "browse",
  "review",
  "history",
  "statistics",
  "graphics-statistics",
  "settings",
  "weighted",
  "planner",
  "transfer",
  "deck-summary",
  "deck-options",
  "note-types",
  "overview",
  "assistant-inbox",
  "related-notes",
  "quick-search",
  "media",
  "simulation",
] as const;
export type PanelType = (typeof PANEL_TYPES)[number];

export interface WelcomePanelConfig {
  readonly kind?: "welcome";
}

export interface NotesPanelConfig {
  readonly kind?: "notes";
  readonly deckId?: string | null;
  readonly noteId?: string | null;
}

export interface BrowserPanelConfig {
  readonly kind?: "browser";
}

export interface BrowsePanelConfig {
  readonly kind?: "browse";
}

export interface ReviewPanelConfig {
  readonly kind?: "review";
}

export interface HistoryPanelConfig {
  readonly kind?: "history";
}

export interface StatisticsPanelConfig {
  readonly kind?: "statistics";
}

export interface GraphicsStatisticsPanelConfig {
  readonly kind?: "graphics-statistics";
}

export interface SettingsPanelConfig {
  readonly kind?: "settings";
}

export interface WeightedPanelConfig {
  readonly kind?: "weighted";
}

export interface PlannerPanelConfig {
  readonly kind?: "planner";
}

export interface TransferPanelConfig {
  readonly kind?: "transfer";
  readonly deckId?: string | null;
}

export interface DeckSummaryPanelConfig {
  readonly kind?: "deck-summary";
  readonly deckId?: string | null;
}

export interface NoteTypesPanelConfig {
  readonly kind?: "note-types";
}

export interface OverviewPanelConfig {
  readonly kind?: "overview";
}

export interface DeckOptionsPanelConfig {
  readonly kind?: "deck-options";
  readonly deckId?: string | null;
}

export interface AssistantInboxPanelConfig {
  readonly kind?: "assistant-inbox";
  readonly batchId?: string | null;
}

export interface RelatedNotesPanelConfig {
  readonly kind?: "related-notes";
  readonly noteId?: string | null;
}

export interface QuickSearchPanelConfig {
  readonly kind?: "quick-search";
}

export interface MediaPanelConfig {
  readonly kind?: "media";
}

export interface SimulationPanelConfig {
  readonly kind?: "simulation";
}

export type PanelInstance = {
  id: string;
  title: string;
} & (
  | { type: "welcome"; config: WelcomePanelConfig }
  | { type: "notes"; config: NotesPanelConfig }
  | { type: "browser"; config: BrowserPanelConfig }
  | { type: "browse"; config: BrowsePanelConfig }
  | { type: "review"; config: ReviewPanelConfig }
  | { type: "history"; config: HistoryPanelConfig }
  | { type: "statistics"; config: StatisticsPanelConfig }
  | { type: "graphics-statistics"; config: GraphicsStatisticsPanelConfig }
  | { type: "settings"; config: SettingsPanelConfig }
  | { type: "weighted"; config: WeightedPanelConfig }
  | { type: "planner"; config: PlannerPanelConfig }
  | { type: "transfer"; config: TransferPanelConfig }
  | { type: "deck-summary"; config: DeckSummaryPanelConfig }
  | { type: "deck-options"; config: DeckOptionsPanelConfig }
  | { type: "note-types"; config: NoteTypesPanelConfig }
  | { type: "overview"; config: OverviewPanelConfig }
  | { type: "assistant-inbox"; config: AssistantInboxPanelConfig }
  | { type: "related-notes"; config: RelatedNotesPanelConfig }
  | { type: "quick-search"; config: QuickSearchPanelConfig }
  | { type: "media"; config: MediaPanelConfig }
  | { type: "simulation"; config: SimulationPanelConfig }
);

export interface PanelServices {
  client: FsrsCardsClient;
  events: WorkbenchEventBus;
  platform: PlatformAdapter;
  /** True only when the desktop shell owns and has initialized profiles. */
  profilesManaged: boolean;
}

export interface PanelProps {
  instance: PanelInstance;
  /** True while this panel is Dockview's active pane; window shortcuts may act. */
  active?: boolean;
}

export interface PanelDefinition {
  type: PanelType;
  title: string;
  defaultConfig: PanelInstance["config"];
  component: ComponentType<PanelProps>;
}

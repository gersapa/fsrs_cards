import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface DeckSummaryPanelConfig {
  readonly kind?: "deck-summary";
  readonly deckId?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "deck-summary": true;
  }
  interface PanelConfigMap {
    "deck-summary": DeckSummaryPanelConfig;
  }
}

export const definition = {
  type: "deck-summary",
  title: "Deck Summary",
  defaultConfig: { kind: "deck-summary" },
  component: lazyPanel(() =>
    import("./DeckSummaryPanel").then((module) => ({ default: module.DeckSummaryPanel })),
  ),
} satisfies PanelDefinition<"deck-summary">;

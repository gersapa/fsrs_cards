import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface DeckOptionsPanelConfig {
  readonly kind?: "deck-options";
  readonly deckId?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "deck-options": true;
  }
  interface PanelConfigMap {
    "deck-options": DeckOptionsPanelConfig;
  }
}

export const definition = {
  type: "deck-options",
  title: "Deck Options",
  defaultConfig: { kind: "deck-options" },
  component: lazyPanel(() =>
    import("./DeckOptionsPanel").then((module) => ({ default: module.DeckOptionsPanel })),
  ),
} satisfies PanelDefinition<"deck-options">;

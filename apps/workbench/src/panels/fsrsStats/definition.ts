import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface FsrsStatsPanelConfig {
  readonly kind?: "fsrs-stats";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "fsrs-stats": true;
  }
  interface PanelConfigMap {
    "fsrs-stats": FsrsStatsPanelConfig;
  }
}

export const definition = {
  type: "fsrs-stats",
  title: "FSRS Stats",
  defaultConfig: { kind: "fsrs-stats" },
  component: lazyPanel(() =>
    import("./FsrsStatsPanel").then((module) => ({
      default: module.FsrsStatsPanel,
    })),
  ),
} satisfies PanelDefinition<"fsrs-stats">;

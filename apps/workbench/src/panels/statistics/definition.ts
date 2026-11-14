import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface StatisticsPanelConfig {
  readonly kind?: "statistics";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "statistics": true;
  }
  interface PanelConfigMap {
    "statistics": StatisticsPanelConfig;
  }
}

export const definition = {
  type: "statistics",
  title: "Statistics",
  defaultConfig: { kind: "statistics" },
  component: lazyPanel(() =>
    import("./StatisticsPanel").then((module) => ({ default: module.StatisticsPanel })),
  ),
} satisfies PanelDefinition<"statistics">;

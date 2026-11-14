import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface GraphicsStatisticsPanelConfig {
  readonly kind?: "graphics-statistics";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "graphics-statistics": true;
  }
  interface PanelConfigMap {
    "graphics-statistics": GraphicsStatisticsPanelConfig;
  }
}

export const definition = {
  type: "graphics-statistics",
  title: "Graphics Statistics",
  defaultConfig: { kind: "graphics-statistics" },
  component: lazyPanel(() =>
    import("./GraphicsStatisticsPanel").then((module) => ({ default: module.GraphicsStatisticsPanel })),
  ),
} satisfies PanelDefinition<"graphics-statistics">;

import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface WeightedPanelConfig {
  readonly kind?: "weighted";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "weighted": true;
  }
  interface PanelConfigMap {
    "weighted": WeightedPanelConfig;
  }
}

export const definition = {
  type: "weighted",
  title: "Weighted Review",
  defaultConfig: { kind: "weighted" },
  component: lazyPanel(() =>
    import("./WeightedPanel").then((module) => ({ default: module.WeightedPanel })),
  ),
} satisfies PanelDefinition<"weighted">;

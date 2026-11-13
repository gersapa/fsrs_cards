import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface PlannerPanelConfig {
  readonly kind?: "planner";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "planner": true;
  }
  interface PanelConfigMap {
    "planner": PlannerPanelConfig;
  }
}

export const definition = {
  type: "planner",
  title: "Planner",
  defaultConfig: { kind: "planner" },
  component: lazyPanel(() =>
    import("./PlannerPanel").then((module) => ({ default: module.PlannerPanel })),
  ),
} satisfies PanelDefinition<"planner">;

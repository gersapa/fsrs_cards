import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface OverviewPanelConfig {
  readonly kind?: "overview";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "overview": true;
  }
  interface PanelConfigMap {
    "overview": OverviewPanelConfig;
  }
}

export const definition = {
  type: "overview",
  title: "Overview",
  defaultConfig: { kind: "overview" },
  component: lazyPanel(() =>
    import("./OverviewPanel").then((module) => ({ default: module.OverviewPanel })),
  ),
} satisfies PanelDefinition<"overview">;

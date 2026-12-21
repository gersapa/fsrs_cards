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

const loadOverviewPanel = () =>
  import("./OverviewPanel").then((module) => ({ default: module.OverviewPanel }));
const OverviewPanelComponent = lazyPanel(loadOverviewPanel);

export const definition = {
  type: "overview",
  title: "Overview",
  defaultConfig: { kind: "overview" },
  component: OverviewPanelComponent,
  preload: OverviewPanelComponent.preload,
} satisfies PanelDefinition<"overview">;

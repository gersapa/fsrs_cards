import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface HistoryPanelConfig {
  readonly kind?: "history";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "history": true;
  }
  interface PanelConfigMap {
    "history": HistoryPanelConfig;
  }
}

export const definition = {
  type: "history",
  title: "Session History",
  defaultConfig: { kind: "history" },
  component: lazyPanel(() =>
    import("./HistoryPanel").then((module) => ({ default: module.HistoryPanel })),
  ),
} satisfies PanelDefinition<"history">;

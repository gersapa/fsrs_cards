import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface RevisionSchedulerPanelConfig {
  readonly kind?: "revision-scheduler";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "revision-scheduler": true;
  }
  interface PanelConfigMap {
    "revision-scheduler": RevisionSchedulerPanelConfig;
  }
}

export const definition = {
  type: "revision-scheduler",
  title: "Revision scheduler",
  defaultConfig: { kind: "revision-scheduler" },
  component: lazyPanel(() =>
    import("./RevisionSchedulerPanel").then((module) => ({
      default: module.RevisionSchedulerPanel,
    })),
  ),
} satisfies PanelDefinition<"revision-scheduler">;

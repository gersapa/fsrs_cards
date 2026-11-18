import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface RecycleBinPanelConfig {
  readonly kind?: "recycle-bin";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "recycle-bin": true;
  }
  interface PanelConfigMap {
    "recycle-bin": RecycleBinPanelConfig;
  }
}

export const definition = {
  type: "recycle-bin",
  title: "Recycle Bin",
  defaultConfig: { kind: "recycle-bin" },
  component: lazyPanel(() =>
    import("./RecycleBinPanel").then((module) => ({
      default: module.RecycleBinPanel,
    })),
  ),
} satisfies PanelDefinition<"recycle-bin">;

import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface RevisionSimulatorPanelConfig {
  readonly kind?: "revision-simulator";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "revision-simulator": true;
  }
  interface PanelConfigMap {
    "revision-simulator": RevisionSimulatorPanelConfig;
  }
}

export const definition = {
  type: "revision-simulator",
  title: "Revision simulator",
  defaultConfig: { kind: "revision-simulator" },
  component: lazyPanel(() =>
    import("./RevisionSimulatorPanel").then((module) => ({
      default: module.RevisionSimulatorPanel,
    })),
  ),
} satisfies PanelDefinition<"revision-simulator">;

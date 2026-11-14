import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface SimulationPanelConfig {
  readonly kind?: "simulation";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "simulation": true;
  }
  interface PanelConfigMap {
    "simulation": SimulationPanelConfig;
  }
}

export const definition = {
  type: "simulation",
  title: "Simulation",
  defaultConfig: { kind: "simulation" },
  component: lazyPanel(() =>
    import("./SimulationPanel").then((module) => ({ default: module.SimulationPanel })),
  ),
} satisfies PanelDefinition<"simulation">;

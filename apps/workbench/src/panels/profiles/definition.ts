import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface ProfilesPanelConfig {
  readonly kind?: "profiles";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "profiles": true;
  }
  interface PanelConfigMap {
    "profiles": ProfilesPanelConfig;
  }
}

export const definition = {
  type: "profiles",
  title: "Profiles",
  defaultConfig: { kind: "profiles" },
  component: lazyPanel(() =>
    import("./ProfilesPanel").then((module) => ({ default: module.ProfilesPanel })),
  ),
} satisfies PanelDefinition<"profiles">;

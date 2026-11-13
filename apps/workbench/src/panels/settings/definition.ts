import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface SettingsPanelConfig {
  readonly kind?: "settings";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "settings": true;
  }
  interface PanelConfigMap {
    "settings": SettingsPanelConfig;
  }
}

export const definition = {
  type: "settings",
  title: "Settings",
  defaultConfig: { kind: "settings" },
  component: lazyPanel(() =>
    import("./SettingsPanel").then((module) => ({ default: module.SettingsPanel })),
  ),
} satisfies PanelDefinition<"settings">;

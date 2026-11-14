import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface BrowserPanelConfig {
  readonly kind?: "browser";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "browser": true;
  }
  interface PanelConfigMap {
    "browser": BrowserPanelConfig;
  }
}

export const definition = {
  type: "browser",
  title: "Start Session",
  defaultConfig: { kind: "browser" },
  component: lazyPanel(() =>
    import("./BrowserPanel").then((module) => ({ default: module.BrowserPanel })),
  ),
} satisfies PanelDefinition<"browser">;

import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface QuickSearchPanelConfig {
  readonly kind?: "quick-search";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "quick-search": true;
  }
  interface PanelConfigMap {
    "quick-search": QuickSearchPanelConfig;
  }
}

export const definition = {
  type: "quick-search",
  title: "Quick Search",
  defaultConfig: { kind: "quick-search" },
  component: lazyPanel(() =>
    import("./QuickSearchPanel").then((module) => ({ default: module.QuickSearchPanel })),
  ),
} satisfies PanelDefinition<"quick-search">;

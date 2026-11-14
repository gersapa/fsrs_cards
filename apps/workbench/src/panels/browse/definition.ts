import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface BrowsePanelConfig {
  readonly kind?: "browse";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "browse": true;
  }
  interface PanelConfigMap {
    "browse": BrowsePanelConfig;
  }
}

export const definition = {
  type: "browse",
  title: "Browse",
  defaultConfig: { kind: "browse" },
  component: lazyPanel(() =>
    import("./BrowsePanel").then((module) => ({ default: module.BrowsePanel })),
  ),
} satisfies PanelDefinition<"browse">;

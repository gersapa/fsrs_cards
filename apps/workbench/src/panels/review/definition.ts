import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface ReviewPanelConfig {
  readonly kind?: "review";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "review": true;
  }
  interface PanelConfigMap {
    "review": ReviewPanelConfig;
  }
}

export const definition = {
  type: "review",
  title: "Review",
  defaultConfig: { kind: "review" },
  component: lazyPanel(() =>
    import("./ReviewPanel").then((module) => ({ default: module.ReviewPanel })),
  ),
} satisfies PanelDefinition<"review">;

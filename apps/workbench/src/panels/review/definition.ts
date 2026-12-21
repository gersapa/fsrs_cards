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

const loadReviewPanel = () =>
  import("./ReviewPanel").then((module) => ({ default: module.ReviewPanel }));
const ReviewPanelComponent = lazyPanel(loadReviewPanel);

export const definition = {
  type: "review",
  title: "Review",
  defaultConfig: { kind: "review" },
  component: ReviewPanelComponent,
  preload: ReviewPanelComponent.preload,
} satisfies PanelDefinition<"review">;

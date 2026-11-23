import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface ExamPlannerPanelConfig {
  readonly kind?: "exam-planner";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "exam-planner": true;
  }
  interface PanelConfigMap {
    "exam-planner": ExamPlannerPanelConfig;
  }
}

export const definition = {
  type: "exam-planner",
  title: "Exam planner",
  defaultConfig: { kind: "exam-planner" },
  component: lazyPanel(() =>
    import("./ExamPlannerPanel").then((module) => ({
      default: module.ExamPlannerPanel,
    })),
  ),
} satisfies PanelDefinition<"exam-planner">;

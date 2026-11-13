import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface WelcomePanelConfig {
  readonly kind?: "welcome";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "welcome": true;
  }
  interface PanelConfigMap {
    "welcome": WelcomePanelConfig;
  }
}

export const definition = {
  type: "welcome",
  title: "Welcome",
  defaultConfig: { kind: "welcome" },
  component: lazyPanel(() =>
    import("./WelcomePanel").then((module) => ({ default: module.WelcomePanel })),
  ),
} satisfies PanelDefinition<"welcome">;

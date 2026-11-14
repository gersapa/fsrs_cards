import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface MediaPanelConfig {
  readonly kind?: "media";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "media": true;
  }
  interface PanelConfigMap {
    "media": MediaPanelConfig;
  }
}

export const definition = {
  type: "media",
  title: "Media Library",
  defaultConfig: { kind: "media" },
  component: lazyPanel(() =>
    import("./MediaPanel").then((module) => ({ default: module.MediaPanel })),
  ),
} satisfies PanelDefinition<"media">;

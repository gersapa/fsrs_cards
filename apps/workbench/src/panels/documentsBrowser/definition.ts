import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface DocumentsBrowserPanelConfig {
  readonly kind?: "documents-browser";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "documents-browser": true;
  }
  interface PanelConfigMap {
    "documents-browser": DocumentsBrowserPanelConfig;
  }
}

export const definition = {
  type: "documents-browser",
  title: "Document browser",
  defaultConfig: { kind: "documents-browser" },
  component: lazyPanel(() =>
    import("./DocumentsBrowserPanel").then((module) => ({
      default: module.DocumentsBrowserPanel,
    })),
  ),
} satisfies PanelDefinition<"documents-browser">;

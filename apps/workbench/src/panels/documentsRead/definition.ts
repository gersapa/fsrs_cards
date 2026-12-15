import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface DocumentsReadPanelConfig {
  readonly kind?: "documents-read";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "documents-read": true;
  }
  interface PanelConfigMap {
    "documents-read": DocumentsReadPanelConfig;
  }
}

export const definition = {
  type: "documents-read",
  title: "Read documents",
  defaultConfig: { kind: "documents-read" },
  component: lazyPanel(() =>
    import("./DocumentsReadPanel").then((module) => ({
      default: module.DocumentsReadPanel,
    })),
  ),
} satisfies PanelDefinition<"documents-read">;

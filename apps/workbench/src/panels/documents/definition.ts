import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface DocumentsPanelConfig {
  readonly kind?: "documents";
  readonly documentId?: string | null;
  /** Open in read (Preview) mode; New document leaves this unset for edit mode. */
  readonly preview?: boolean;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "documents": true;
  }
  interface PanelConfigMap {
    "documents": DocumentsPanelConfig;
  }
}

const loadDocumentsPanel = () =>
  import("./DocumentsPanel").then((module) => ({
    default: module.DocumentsPanel,
  }));

export const definition = {
  type: "documents",
  title: "Document",
  defaultConfig: { kind: "documents", documentId: null },
  component: lazyPanel(loadDocumentsPanel),
  preload: loadDocumentsPanel,
} satisfies PanelDefinition<"documents">;

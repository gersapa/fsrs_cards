import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface RelatedNotesPanelConfig {
  readonly kind?: "related-notes";
  readonly noteId?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "related-notes": true;
  }
  interface PanelConfigMap {
    "related-notes": RelatedNotesPanelConfig;
  }
}

export const definition = {
  type: "related-notes",
  title: "Related Notes",
  defaultConfig: { kind: "related-notes" },
  component: lazyPanel(() =>
    import("./RelatedNotesPanel").then((module) => ({ default: module.RelatedNotesPanel })),
  ),
} satisfies PanelDefinition<"related-notes">;

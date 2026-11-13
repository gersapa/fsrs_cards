import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface NotesPanelConfig {
  readonly kind?: "notes";
  readonly deckId?: string | null;
  readonly noteId?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "notes": true;
  }
  interface PanelConfigMap {
    "notes": NotesPanelConfig;
  }
}

export const definition = {
  type: "notes",
  title: "Notes",
  defaultConfig: { kind: "notes" },
  component: lazyPanel(() =>
    import("./NotesPanel").then((module) => ({ default: module.NotesPanel })),
  ),
} satisfies PanelDefinition<"notes">;

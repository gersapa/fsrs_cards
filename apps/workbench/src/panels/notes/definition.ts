import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface NotesPanelConfig {
  readonly kind?: "notes";
  readonly deckId?: string | null;
  readonly noteId?: string | null;
  /** One-shot Quick Note compose seed; content lives in memory, not layout. */
  readonly draftToken?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "notes": true;
  }
  interface PanelConfigMap {
    "notes": NotesPanelConfig;
  }
}

const loadNotesPanel = () =>
  import("./NotesPanel").then((module) => ({ default: module.NotesPanel }));

export const definition = {
  type: "notes",
  title: "Notes",
  defaultConfig: { kind: "notes" },
  component: lazyPanel(loadNotesPanel),
  preload: loadNotesPanel,
} satisfies PanelDefinition<"notes">;

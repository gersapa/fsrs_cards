import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface NoteTypesPanelConfig {
  readonly kind?: "note-types";
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "note-types": true;
  }
  interface PanelConfigMap {
    "note-types": NoteTypesPanelConfig;
  }
}

export const definition = {
  type: "note-types",
  title: "Note Types",
  defaultConfig: { kind: "note-types" },
  component: lazyPanel(() =>
    import("./NoteTypesPanel").then((module) => ({ default: module.NoteTypesPanel })),
  ),
} satisfies PanelDefinition<"note-types">;

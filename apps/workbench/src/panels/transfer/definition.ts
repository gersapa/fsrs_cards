import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface TransferPanelConfig {
  readonly kind?: "transfer";
  readonly deckId?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "transfer": true;
  }
  interface PanelConfigMap {
    "transfer": TransferPanelConfig;
  }
}

export const definition = {
  type: "transfer",
  title: "Import / Export",
  defaultConfig: { kind: "transfer" },
  component: lazyPanel(() =>
    import("./TransferPanel").then((module) => ({ default: module.TransferPanel })),
  ),
} satisfies PanelDefinition<"transfer">;

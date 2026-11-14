import { lazyPanel } from "../../shell/lazyPanel";
import type { PanelDefinition } from "../../shell/panelTypes";

export interface AssistantInboxPanelConfig {
  readonly kind?: "assistant-inbox";
  readonly batchId?: string | null;
}

declare module "../../shell/panelTypes" {
  interface PanelTypeMap {
    "assistant-inbox": true;
  }
  interface PanelConfigMap {
    "assistant-inbox": AssistantInboxPanelConfig;
  }
}

export const definition = {
  type: "assistant-inbox",
  title: "AI Inbox",
  defaultConfig: { kind: "assistant-inbox" },
  component: lazyPanel(() =>
    import("./AssistantInboxPanel").then((module) => ({ default: module.AssistantInboxPanel })),
  ),
} satisfies PanelDefinition<"assistant-inbox">;

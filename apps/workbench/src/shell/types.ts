import type { FsrsCardsClient } from "@fsrs-cards/api-client";

import type { PlatformAdapter } from "../platform/types";
import type { WorkbenchEventBus } from "./events";

export type {
  PanelConfigFor,
  PanelDefinition,
  PanelInstance,
  PanelProps,
  PanelType,
} from "./panelTypes";

export interface PanelServices {
  client: FsrsCardsClient;
  events: WorkbenchEventBus;
  platform: PlatformAdapter;
  /** True only when the desktop shell owns and has initialized profiles. */
  profilesManaged: boolean;
}

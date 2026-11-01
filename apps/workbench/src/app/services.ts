import { createFsrsCardsClient } from "@fsrs-cards/api-client";

import type { BackendConfig, PlatformAdapter } from "../platform";
import { WorkbenchEventBus } from "../shell/events";
import type { PanelServices } from "../shell/types";

export function createPanelServices(
  config: BackendConfig,
  platform: PlatformAdapter,
): PanelServices {
  return {
    client: createFsrsCardsClient({
      baseUrl: config.baseUrl,
      authToken: config.token,
    }),
    events: new WorkbenchEventBus(),
    platform,
  };
}

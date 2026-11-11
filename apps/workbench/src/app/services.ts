import { createFsrsCardsClient, type FsrsCardsApiError } from "@fsrs-cards/api-client";

import type { BackendConfig, PlatformAdapter } from "../platform";
import { WorkbenchEventBus } from "../shell/events";
import type { PanelServices } from "../shell/types";

export interface PanelServiceOptions {
  onUnauthorized?: (error: FsrsCardsApiError) => void;
  profilesManaged?: boolean;
}

export function createPanelServices(
  config: BackendConfig,
  platform: PlatformAdapter,
  options: PanelServiceOptions = {},
): PanelServices {
  return {
    client: createFsrsCardsClient({
      baseUrl: config.baseUrl,
      authToken: config.token,
      onUnauthorized: options.onUnauthorized,
    }),
    events: new WorkbenchEventBus(),
    platform,
    profilesManaged: options.profilesManaged ?? false,
  };
}

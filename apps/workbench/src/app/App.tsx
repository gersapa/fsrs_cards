import { createFsrsCardsClient } from "@fsrs-cards/api-client";
import { useMemo } from "react";

import { createPlatformAdapter } from "../platform";
import { WorkbenchEventBus } from "../shell/events";
import { PanelServicesProvider } from "../shell/PanelServicesContext";
import { Workbench } from "../shell/Workbench";
import type { PanelServices } from "../shell/types";

export function App() {
  const services = useMemo<PanelServices>(
    () => ({
      client: createFsrsCardsClient({
        baseUrl: import.meta.env.VITE_API_BASE_URL ?? "/api",
      }),
      events: new WorkbenchEventBus(),
      platform: createPlatformAdapter(),
    }),
    [],
  );

  return (
    <PanelServicesProvider services={services}>
      <Workbench services={services} />
    </PanelServicesProvider>
  );
}

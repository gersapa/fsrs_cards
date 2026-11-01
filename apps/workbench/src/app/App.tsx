import { useEffect, useMemo, useState } from "react";

import { createPlatformAdapter } from "../platform";
import type { BackendInfo, PlatformAdapter } from "../platform";
import { PanelServicesProvider } from "../shell/PanelServicesContext";
import { Workbench } from "../shell/Workbench";
import type { PanelServices } from "../shell/types";
import { BootScreen } from "./BootScreen";
import { createPanelServices } from "./services";

export function App() {
  const platform = useMemo<PlatformAdapter>(() => createPlatformAdapter(), []);
  const [backend, setBackend] = useState<BackendInfo | null>(null);
  const [services, setServices] = useState<PanelServices | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBackend(null);
    setServices(null);
    void platform.resolveBackend().then((info) => {
      if (cancelled) {
        return;
      }
      setBackend(info);
      if (info.status === "ready") {
        setServices(createPanelServices(info, platform));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [platform, attempt]);

  const logPath = backend?.logPath;

  async function retry(): Promise<void> {
    await platform.restartBackend().catch(() => undefined);
    setAttempt((value) => value + 1);
  }

  if (services) {
    return (
      <PanelServicesProvider services={services}>
        <Workbench services={services} />
      </PanelServicesProvider>
    );
  }

  return (
    <BootScreen
      status={backend?.status === "error" ? "error" : "starting"}
      info={backend ?? undefined}
      onRetry={() => void retry()}
      onReveal={
        logPath
          ? () => {
              void platform.revealPath(logPath);
            }
          : undefined
      }
    />
  );
}

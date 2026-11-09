import { createContext, useContext, type ReactNode } from "react";

import { MediaProvider } from "../media/MediaContext";
import type { PlatformAdapter } from "../platform/types";
import type { PanelServices } from "./types";

const PanelServicesContext = createContext<PanelServices | null>(null);

export function PanelServicesProvider({
  services,
  children,
}: {
  services: PanelServices;
  children: ReactNode;
}) {
  return (
    <PanelServicesContext.Provider value={services}>
      <MediaProvider services={services}>{children}</MediaProvider>
    </PanelServicesContext.Provider>
  );
}

export function useServices(): PanelServices {
  const services = useContext(PanelServicesContext);
  if (!services) {
    throw new Error("useServices must be used inside PanelServicesProvider.");
  }
  return services;
}

export function usePlatform(): PlatformAdapter {
  return useServices().platform;
}

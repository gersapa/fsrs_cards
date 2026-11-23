import type { ProfileSummary } from "../../platform";
import { pauseRunningSet } from "../runningSession";
import type { PanelServices } from "../types";

/**
 * Switch the active desktop profile: pause a running set, restart the library
 * backend, and reload the workbench so every panel reconnects.
 */
export async function switchToProfile(
  services: Pick<PanelServices, "client" | "events" | "platform">,
  profile: ProfileSummary,
): Promise<void> {
  await pauseRunningSet(services.client, services.events);
  await services.platform.switchProfile(profile.id);
  window.location.reload();
}

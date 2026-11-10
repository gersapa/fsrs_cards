import {
  FsrsCardsApiError,
  type FsrsCardsClient,
  type SessionStateOut,
} from "@fsrs-cards/api-client";

import type { WorkbenchEventBus } from "./events";

/**
 * Study Now's zero-friction entry to another scope. The one-running-set rule
 * pauses the current set rather than abandoning it, so the requested stream or
 * filtered set can start. Progress is preserved and the set can be resumed from
 * Session History.
 */
export async function pauseRunningSet(
  client: FsrsCardsClient,
  events: WorkbenchEventBus,
): Promise<SessionStateOut | null> {
  const active = await client.getActiveSession();
  if (!active || active.session.status !== "active") {
    return null;
  }
  let paused: SessionStateOut;
  try {
    paused = await client.pauseSession(active.session.session_id);
  } catch (caught) {
    // The set ended between the read and the pause; nothing is running now.
    if (caught instanceof FsrsCardsApiError && caught.status === 409) {
      return null;
    }
    throw caught;
  }
  events.emit("session.paused", { sessionId: paused.session.session_id });
  return paused;
}

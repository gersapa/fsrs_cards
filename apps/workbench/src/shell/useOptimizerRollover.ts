/**
 * The always-mounted controller for the opt-in mid-review rollover.
 *
 * It lives in the shell because the Study Mode header only mounts in the Decks
 * activity. One attempt per expired session id; the rejected grade is never
 * replayed.
 */

import { useEffect, useRef } from "react";

import { fallbackText } from "./studyModePlan";
import type { PanelServices } from "./types";
import { getOptimizerAutoRollover } from "./optimizerRolloverPreference";
import { rolloverOptimizerSession } from "./optimizerRollover";
import { saveStudyMode } from "./studyMode";

export function useOptimizerRollover(services: PanelServices): void {
  const { client, events } = services;
  const attempted = useRef(new Set<string>());
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    return events.on("session.rolloverRequested", ({ sessionId }) => {
      if (
        !getOptimizerAutoRollover() ||
        attempted.current.has(sessionId) ||
        inFlight.current.has(sessionId)
      ) {
        return;
      }
      inFlight.current.add(sessionId);
      void (async () => {
        try {
          const outcome = await rolloverOptimizerSession(client, events);
          attempted.current.add(sessionId);
          if (outcome.kind === "started") {
            saveStudyMode("exam");
          } else {
            saveStudyMode("srs");
            events.emit("status.hint", {
              text: fallbackText(
                outcome.reason ?? "optimizer_rollover_failed",
              ),
            });
          }
        } catch {
          attempted.current.add(sessionId);
          saveStudyMode("srs");
          events.emit("status.hint", {
            text: fallbackText("optimizer_rollover_failed"),
          });
        } finally {
          inFlight.current.delete(sessionId);
        }
      })();
    });
  }, [client, events]);
}

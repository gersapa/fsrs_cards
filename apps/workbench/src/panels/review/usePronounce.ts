/**
 * Review-side controller for the Pronunciation Helper.
 *
 * One hook instance per Review pane; playback itself is a shell singleton so
 * only one pane can speak at a time.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PronunciationStatusOut } from "@fsrs-cards/api-client";

import { useServices } from "../../shell/PanelServicesContext";
import {
  getPronunciationPreferences,
  subscribePronunciationPreferences,
} from "../../shell/pronunciationPreferences";
import {
  MAX_PRONUNCIATION_CHARS,
  remainingPronunciationDelay,
  resolvePronunciationVoice,
  sleepMs,
} from "../../shell/pronunciation";
import {
  beginPronunciationRequest,
  isPronunciationPlaying,
  isPronunciationRequestCurrent,
  playPronunciation,
  setPronunciationRate,
  stopPronunciation,
  subscribePronunciationPlayback,
} from "../../shell/pronunciationPlayback";

export interface PronounceController {
  enabled: boolean;
  available: boolean;
  status: PronunciationStatusOut | null;
  playing: boolean;
  speak: (text: string) => void;
  stop: () => void;
}

export function usePronounce(cardId: string | null): PronounceController {
  const { client, events } = useServices();
  const owner = useId();
  const preferences = useSyncExternalStore(
    subscribePronunciationPreferences,
    getPronunciationPreferences,
    getPronunciationPreferences,
  );
  const [status, setStatus] = useState<PronunciationStatusOut | null>(null);
  const [playing, setPlaying] = useState(() => isPronunciationPlaying(owner));
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      stopPronunciation(owner);
    };
  }, [owner]);

  useEffect(() => subscribePronunciationPlayback(() => {
    setPlaying(isPronunciationPlaying(owner));
  }), [owner]);

  useEffect(() => {
    if (!preferences.enabled) {
      return;
    }
    let cancelled = false;
    client
      .getPronunciationStatus()
      .then((next) => {
        if (!cancelled) {
          setStatus(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, preferences.enabled]);

  useEffect(() => {
    setPronunciationRate(preferences.rate, owner);
  }, [owner, preferences.rate]);

  useEffect(() => {
    stopPronunciation(owner);
  }, [cardId, owner]);

  useEffect(() => {
    if (preferences.enabled) {
      return;
    }
    abortRef.current?.abort();
    stopPronunciation(owner);
  }, [preferences.enabled, owner]);

  useEffect(() => {
    if (!playing) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      stopPronunciation(owner);
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [owner, playing]);

  const speak = useCallback(
    (raw: string) => {
      if (!preferences.enabled) {
        return;
      }
      const requestedAt = Date.now();
      const text = raw.trim();
      if (text.length === 0) {
        return;
      }
      if (Array.from(text).length > MAX_PRONUNCIATION_CHARS) {
        events.emit("status.hint", {
          text: `Select at most ${MAX_PRONUNCIATION_CHARS} characters to pronounce.`,
        });
        return;
      }
      if (status === null || !status.available) {
        events.emit("status.hint", {
          text:
            status?.hint ??
            "Pronunciation is unavailable. Check Settings → Pronunciation.",
        });
        return;
      }
      const voice = resolvePronunciationVoice(status.voices, preferences);
      if (voice === null) {
        events.emit("status.hint", {
          text: `No ${preferences.language} pronunciation voice is installed.`,
        });
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const token = beginPronunciationRequest(owner);
      const current = () =>
        !controller.signal.aborted &&
        mountedRef.current &&
        isPronunciationRequestCurrent(owner, token);
      client
        .synthesizePronunciation(
          { text, voice_id: voice.id },
          { signal: controller.signal },
        )
        .then(async (audio) => {
          if (!current()) {
            return;
          }
          const remaining = remainingPronunciationDelay(
            preferences.delayMs,
            Date.now() - requestedAt,
          );
          if (remaining > 0) {
            await sleepMs(remaining, controller.signal);
          }
          if (!current()) {
            return;
          }
          await playPronunciation(audio, preferences.rate, owner);
        })
        .catch((error: unknown) => {
          if (!current()) {
            return;
          }
          events.emit("status.hint", {
            text:
              error instanceof DOMException &&
              error.name === "NotAllowedError"
                ? "Click again to allow audio playback."
                : error instanceof Error && error.message
                  ? error.message
                  : "Pronunciation is unavailable.",
          });
        });
    },
    [client, events, owner, preferences, status],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    stopPronunciation(owner);
  }, [owner]);

  return {
    enabled: preferences.enabled,
    available: status?.available ?? false,
    status,
    playing,
    speak,
    stop,
  };
}

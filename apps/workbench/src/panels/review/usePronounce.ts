/**
 * Review-side controller for the Pronunciation Helper.
 *
 * One hook instance per Review pane; playback itself is a shell singleton so
 * only one pane can speak at a time.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PronunciationStatusOut } from "@fsrs-cards/api-client";

import { useServices } from "../../shell/PanelServicesContext";
import {
  getPronunciationPreferences,
  subscribePronunciationPreferences,
} from "../../shell/pronunciationPreferences";
import {
  MAX_PRONUNCIATION_CHARS,
  resolvePronunciationVoice,
} from "../../shell/pronunciation";
import {
  isPronunciationPlaying,
  playPronunciation,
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
  const preferences = useSyncExternalStore(
    subscribePronunciationPreferences,
    getPronunciationPreferences,
    getPronunciationPreferences,
  );
  const [status, setStatus] = useState<PronunciationStatusOut | null>(null);
  const [playing, setPlaying] = useState(isPronunciationPlaying);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      stopPronunciation();
    };
  }, []);

  useEffect(() => subscribePronunciationPlayback(() => {
    setPlaying(isPronunciationPlaying());
  }), []);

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
    stopPronunciation();
  }, [cardId]);

  useEffect(() => {
    if (preferences.enabled) {
      return;
    }
    abortRef.current?.abort();
    stopPronunciation();
  }, [preferences.enabled]);

  useEffect(() => {
    if (!playing) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      stopPronunciation();
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [playing]);

  const speak = useCallback(
    (raw: string) => {
      if (!preferences.enabled) {
        return;
      }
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
      client
        .synthesizePronunciation(
          { text, voice_id: voice.id },
          { signal: controller.signal },
        )
        .then((audio) => {
          if (controller.signal.aborted || !mountedRef.current) {
            return;
          }
          return playPronunciation(audio, preferences.rate);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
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
    [client, events, preferences, status],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    stopPronunciation();
  }, []);

  return {
    enabled: preferences.enabled,
    available: status?.available ?? false,
    status,
    playing,
    speak,
    stop,
  };
}

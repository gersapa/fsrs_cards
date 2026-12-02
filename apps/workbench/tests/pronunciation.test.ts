import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRONUNCIATION_PREFERENCES,
  type PronunciationPreferences,
} from "../src/shell/pronunciationPreferences";
import { resolvePronunciationVoice } from "../src/shell/pronunciation";
import type { PronunciationStatusOut } from "@fsrs-cards/api-client";

const VOICES: PronunciationStatusOut["voices"] = [
  {
    id: "en_US-first",
    name: "English first",
    language: "en",
    sample_rate: 22050,
  },
  {
    id: "de_DE-first",
    name: "German first",
    language: "de",
    sample_rate: 22050,
  },
];

function prefs(
  patch: Partial<PronunciationPreferences>,
): PronunciationPreferences {
  return { ...DEFAULT_PRONUNCIATION_PREFERENCES, ...patch };
}

describe("pronunciation voice selection", () => {
  it("uses the first voice of the preferred language", () => {
    expect(
      resolvePronunciationVoice(VOICES, prefs({ language: "en" }))?.id,
    ).toBe("en_US-first");
  });

  it("honours an explicit voice in the language", () => {
    expect(
      resolvePronunciationVoice(
        VOICES,
        prefs({ language: "en", voiceId: "en_US-first" }),
      )?.id,
    ).toBe("en_US-first");
  });

  it("falls back to the first voice when the id is stale", () => {
    expect(
      resolvePronunciationVoice(
        VOICES,
        prefs({ language: "en", voiceId: "removed" }),
      )?.id,
    ).toBe("en_US-first");
  });

  it("matches regional language tags", () => {
    expect(
      resolvePronunciationVoice(
        [
          {
            id: "en_US-first",
            name: "English first",
            language: "en-US",
            sample_rate: 22050,
          },
        ],
        prefs({ language: "en" }),
      )?.id,
    ).toBe("en_US-first");
  });

  it("returns null when the language has no installed voice", () => {
    expect(
      resolvePronunciationVoice(VOICES, prefs({ language: "fr" })),
    ).toBeNull();
  });

  it("returns null when nothing is installed", () => {
    expect(resolvePronunciationVoice([], prefs({}))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import {
  DEFAULT_CAPTURE_PREFERENCES,
  normalizeCapturePreferences,
} from "../src/noteTypes/capturePreferences";

describe("capture preferences", () => {
  it("turns both shortcuts on by default", () => {
    expect(DEFAULT_CAPTURE_PREFERENCES).toEqual({
      clozeSugar: true,
      splitShortcut: true,
    });
    expect(normalizeCapturePreferences(null)).toEqual(
      DEFAULT_CAPTURE_PREFERENCES,
    );
    expect(normalizeCapturePreferences({})).toEqual(
      DEFAULT_CAPTURE_PREFERENCES,
    );
  });

  it("keeps boolean choices and ignores unrelated values", () => {
    expect(
      normalizeCapturePreferences({
        clozeSugar: false,
        splitShortcut: true,
      }),
    ).toEqual({ clozeSugar: false, splitShortcut: true });
    expect(
      normalizeCapturePreferences({
        clozeSugar: "false",
        splitShortcut: 0,
      }),
    ).toEqual(DEFAULT_CAPTURE_PREFERENCES);
  });
});

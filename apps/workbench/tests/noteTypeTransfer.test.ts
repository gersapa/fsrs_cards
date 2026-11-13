import { describe, expect, it } from "vitest";

import {
  importPreviewSummary,
  kindLabel,
  noteTypeExportFileName,
} from "../src/panels/noteTypes/noteTypeTransfer";

describe("noteTypeTransfer", () => {
  it("builds a safe .fsznt filename", () => {
    expect(noteTypeExportFileName("Cardiology: custom")).toBe(
      "Cardiology- custom.fsznt",
    );
    expect(noteTypeExportFileName('a\\b/c:d*e?f"g<h>i|j')).toBe(
      "a-b-c-d-e-f-g-h-i-j.fsznt",
    );
    expect(noteTypeExportFileName("   ")).toBe("export.fsznt");
  });

  it("summarizes known and unknown kinds", () => {
    expect(
      importPreviewSummary({
        kind: "multiple_choice",
        field_count: 9,
        template_count: 1,
      }),
    ).toBe("Multiple Choice · 9 fields · 1 card type");
    expect(
      importPreviewSummary({
        kind: "image_occlusion",
        field_count: 5,
        template_count: 1,
      }),
    ).toBe("Image Occlusion · 5 fields · 1 card type");
    expect(kindLabel("future_kind")).toBe("future_kind");
  });
});

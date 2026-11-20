import { describe, expect, it } from "vitest";

import { parentFolder } from "../src/platform/saveLocation";
import {
  importPreviewSummary,
  kindLabel,
  noteTypeExportFileName,
} from "../src/panels/noteTypes/noteTypeTransfer";

describe("noteTypeTransfer", () => {
  const day = new Date(2026, 10, 12);

  it("builds a dated, safe .fsznt filename", () => {
    expect(
      noteTypeExportFileName("Cardiology: custom", "Default", day),
    ).toBe("20261112_Cardiology- custom_Default.fsznt");
    expect(
      noteTypeExportFileName('a\\b/c:d*e?f"g<h>i|j', "A/B", day),
    ).toBe("20261112_a-b-c-d-e-f-g-h-i-j_A-B.fsznt");
    expect(noteTypeExportFileName("   ", "", day)).toBe(
      "20261112_export_default.fsznt",
    );
  });

  it("extracts the folder from a desktop save path", () => {
    expect(
      parentFolder("C:\\Users\\me\\Downloads\\note.fsznt"),
    ).toBe("C:\\Users\\me\\Downloads");
    expect(parentFolder("/home/me/Downloads/note.fsznt")).toBe(
      "/home/me/Downloads",
    );
    expect(parentFolder("note.fsznt")).toBe("");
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

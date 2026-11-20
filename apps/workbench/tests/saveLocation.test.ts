import { describe, expect, it } from "vitest";

import {
  exportedFileNotice,
  parentFolder,
} from "../src/platform/saveLocation";

describe("saveLocation", () => {
  it("returns the folder part of a desktop path", () => {
    expect(parentFolder("C:\\Users\\me\\Downloads\\note.fsznt")).toBe(
      "C:\\Users\\me\\Downloads",
    );
    expect(parentFolder("/home/me/Downloads/note.fsznt")).toBe(
      "/home/me/Downloads",
    );
    expect(parentFolder("note.fsznt")).toBe("");
  });

  it("names the desktop folder when the path is reported", () => {
    expect(
      exportedFileNotice("“Library JSON”", {
        saved: true,
        fileName: "export.json",
        path: "/home/me/exports/export.json",
      }),
    ).toBe("Exported “Library JSON” to /home/me/exports.");
  });

  it("names the chosen folder for a browser picker", () => {
    expect(
      exportedFileNotice("“Q&A CSV”", {
        saved: true,
        fileName: "cards.csv",
        usedPicker: true,
      }),
    ).toBe("Exported “Q&A CSV” as cards.csv to the folder you chose.");
  });

  it("points at the browser download location for the fallback", () => {
    expect(
      exportedFileNotice("the selection", {
        saved: true,
        fileName: "cards.csv",
        usedPicker: false,
      }),
    ).toBe(
      "Exported the selection as cards.csv (check your browser's download location).",
    );
  });
});

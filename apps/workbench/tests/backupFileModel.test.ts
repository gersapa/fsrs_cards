import { describe, expect, it } from "vitest";

import { baseName, defaultBackupFileName } from "../src/panels/settings/backupFileModel";

describe("backup file helpers", () => {
  it("builds a managed manual-copy name", () => {
    expect(
      defaultBackupFileName(new Date(2026, 10, 10, 9, 5, 7)),
    ).toBe("library-20261110-090507-manual.sqlite");
  });

  it("reads a base name from both path styles", () => {
    expect(baseName("D:\\Copies\\my-library.sqlite")).toBe("my-library.sqlite");
    expect(baseName("/home/me/my-library.sqlite")).toBe("my-library.sqlite");
    expect(baseName("my-library.sqlite")).toBe("my-library.sqlite");
  });
});

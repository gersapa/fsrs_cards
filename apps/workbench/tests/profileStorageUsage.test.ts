import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const SOURCE_ROOT = resolve(fileURLToPath(new URL("../src", import.meta.url)));

/**
 * Raw browser storage is allowed only in device-level modules and the storage
 * seam itself. Everything else must use `profileStorage()`. Comments that
 * mention localStorage are ignored; only actual access expressions count.
 */
const STORAGE_ACCESS =
  /\b(?:window|globalThis)\.localStorage\b|\blocalStorage\s*\??\.\s*(?:getItem|setItem|removeItem|clear|key|length)\b/;
const DEVICE_LEVEL = new Set([
  "shell/profileStorage.ts",
  "shell/floatingWindowGeometry.ts",
  "platform/session.ts",
  "theme/theme.ts",
  "shell/layout/storage.ts",
  "noteEditor/NoteEditor.tsx",
  "panels/review/ReviewPanel.tsx",
  "shell/dragConfirm.ts",
  "panels/browse/columnWidths.ts",
  "panels/media/mediaColumnWidths.ts",
  "panels/browse/filterPane.ts",
  "panels/browse/searchSplit.ts",
  "panels/browse/browseViewPrefs.ts",
  "panels/browse/sidebarSections.ts",
  "panels/browse/editorPane.ts",
]);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

describe("profile storage usage", () => {
  it("keeps direct localStorage access to device-level modules", () => {
    const offenders = sourceFiles(SOURCE_ROOT)
      .filter((path) => STORAGE_ACCESS.test(readFileSync(path, "utf8")))
      .map((path) => relative(SOURCE_ROOT, path).replaceAll("\\", "/"))
      .filter((path) => !DEVICE_LEVEL.has(path));
    expect(offenders).toEqual([]);
  });
});

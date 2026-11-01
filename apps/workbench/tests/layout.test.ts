import { describe, expect, it } from "vitest";

import { defaultLayout, migrateLayout } from "../src/shell/layout/migrate";
import { LAYOUT_VERSION } from "../src/shell/layout/schema";

describe("layout persistence", () => {
  it("accepts the default layout", () => {
    const layout = defaultLayout();
    expect(migrateLayout(layout)).toEqual(layout);
    expect(layout.version).toBe(LAYOUT_VERSION);
    expect(layout.panels).toHaveLength(1);
  });

  it("rejects an unknown layout version", () => {
    const layout = { ...defaultLayout(), version: 99 };
    expect(migrateLayout(layout)).toBeNull();
  });

  it("rejects unknown panel types", () => {
    const layout = defaultLayout();
    const invalid = {
      ...layout,
      panels: [{ ...layout.panels[0], type: "mystery" }],
    };
    expect(migrateLayout(invalid)).toBeNull();
  });

  it("rejects stray document content in the layout", () => {
    const layout = { ...defaultLayout(), noteBody: "secret" };
    expect(migrateLayout(layout)).toBeNull();
  });

  it("rejects an empty panel list", () => {
    const layout = { ...defaultLayout(), panels: [], activePanelId: null };
    expect(migrateLayout(layout)).toBeNull();
  });

  it("accepts a notes panel and the library activity", () => {
    const layout = defaultLayout();
    const notes = {
      id: "notes-1",
      type: "notes" as const,
      title: "Notes",
      config: { kind: "notes" as const, deckId: null },
    };
    const candidate = {
      ...layout,
      panels: [...layout.panels, notes],
      shell: { ...layout.shell, activity: "library" as const },
    };
    expect(migrateLayout(candidate)?.panels).toHaveLength(2);
  });

  it("rejects note content stored in a panel config", () => {
    const layout = defaultLayout();
    const invalid = {
      ...layout,
      panels: [
        {
          ...layout.panels[0],
          type: "notes",
          config: { kind: "notes", fields: { front: "secret" } },
        },
      ],
    };
    expect(migrateLayout(invalid)).toBeNull();
  });
});

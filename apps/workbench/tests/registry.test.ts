import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { panelInstanceSchema } from "../src/shell/layout/schema";
import {
  PANEL_REGISTRY,
  PANEL_TYPES,
  createPanelInstance,
} from "../src/shell/panelRegistry";

const PANELS_DIR = fileURLToPath(new URL("../src/panels", import.meta.url));

describe("panel registry", () => {
  it("defines a component for every panel type", () => {
    for (const type of PANEL_TYPES) {
      expect(PANEL_REGISTRY[type].component).toBeTypeOf("function");
      expect(PANEL_REGISTRY[type].type).toBe(type);
    }
  });

  it("registers exactly one definition for every panel directory", () => {
    const directories = readdirSync(PANELS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const directory of directories) {
      expect(existsSync(join(PANELS_DIR, directory, "definition.ts"))).toBe(
        true,
      );
    }
    expect(PANEL_TYPES).toHaveLength(directories.length);
    for (const type of PANEL_TYPES) {
      expect(PANEL_REGISTRY[type].type).toBe(type);
      expect(PANEL_REGISTRY[type].component).toBeTypeOf("function");
    }
  });

  it("keeps the persisted layout schema in sync with the registry", () => {
    const schemaTypes = panelInstanceSchema.options
      .map((option) => {
        const shape = (option as { shape: { type: { value: string } } }).shape;
        return shape.type.value;
      })
      .sort();
    expect(schemaTypes).toEqual([...PANEL_TYPES].sort());
  });

  it("creates independent panel instances with unique ids", () => {
    const first = createPanelInstance("welcome");
    const second = createPanelInstance("welcome");
    expect(first.id).not.toBe(second.id);
    expect(first.title).toBe("Welcome");
  });

  it("preserves an explicit id and title", () => {
    const instance = createPanelInstance("welcome", {
      id: "panel-1",
      title: "Home",
    });
    expect(instance).toMatchObject({
      id: "panel-1",
      title: "Home",
      type: "welcome",
    });
  });

  it("registers the notes panel with its own default config", () => {
    const instance = createPanelInstance("notes");
    expect(instance.type).toBe("notes");
    expect(instance.title).toBe("Notes");
    expect(instance.config).toEqual({ kind: "notes" });
  });
});

import { describe, expect, it } from "vitest";

import { PANEL_REGISTRY, createPanelInstance } from "../src/shell/panelRegistry";
import { PANEL_TYPES } from "../src/shell/types";

describe("panel registry", () => {
  it("defines a component for every panel type", () => {
    for (const type of PANEL_TYPES) {
      expect(PANEL_REGISTRY[type].component).toBeTypeOf("function");
      expect(PANEL_REGISTRY[type].type).toBe(type);
    }
  });

  it("creates independent panel instances with unique ids", () => {
    const first = createPanelInstance("welcome");
    const second = createPanelInstance("welcome");
    expect(first.id).not.toBe(second.id);
    expect(first.title).toBe("Welcome");
  });

  it("preserves an explicit id and title", () => {
    const instance = createPanelInstance("welcome", { id: "panel-1", title: "Home" });
    expect(instance).toMatchObject({ id: "panel-1", title: "Home", type: "welcome" });
  });

  it("registers the notes panel with its own default config", () => {
    const instance = createPanelInstance("notes");
    expect(instance.type).toBe("notes");
    expect(instance.title).toBe("Notes");
    expect(instance.config).toEqual({ kind: "notes" });
  });
});

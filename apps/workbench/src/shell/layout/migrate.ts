import { layoutSchema, type Layout } from "./schema";

export function defaultLayout(): Layout {
  const panel = {
    id: crypto.randomUUID(),
    type: "welcome" as const,
    title: "Welcome",
    config: { kind: "welcome" as const },
  };
  return {
    version: 1,
    panels: [panel],
    activePanelId: panel.id,
    dockview: null,
    shell: { activity: "home", sidebarOpen: true },
  };
}

/**
 * Pure layout migration. Only version 1 exists, so malformed values and unknown
 * fields/versions fall back to the default layout at the call site.
 */
export function migrateLayout(raw: unknown): Layout | null {
  const result = layoutSchema.safeParse(raw);
  return result.success ? result.data : null;
}

import { z } from "zod";

export const LAYOUT_VERSION = 1 as const;

export const ACTIVITY_IDS = ["home", "library", "review", "statistics", "planner"] as const;
export const activitySchema = z.enum(ACTIVITY_IDS);
export type ActivityId = z.infer<typeof activitySchema>;

const welcomePanelConfigSchema = z.strictObject({
  kind: z.literal("welcome").optional(),
});

const notesPanelConfigSchema = z.strictObject({
  kind: z.literal("notes").optional(),
  deckId: z.string().uuid().nullable().optional(),
});

const browserPanelConfigSchema = z.strictObject({
  kind: z.literal("browser").optional(),
});

const reviewPanelConfigSchema = z.strictObject({
  kind: z.literal("review").optional(),
});

const historyPanelConfigSchema = z.strictObject({
  kind: z.literal("history").optional(),
});

const statisticsPanelConfigSchema = z.strictObject({
  kind: z.literal("statistics").optional(),
});

const settingsPanelConfigSchema = z.strictObject({
  kind: z.literal("settings").optional(),
});

const weightedPanelConfigSchema = z.strictObject({
  kind: z.literal("weighted").optional(),
});

const plannerPanelConfigSchema = z.strictObject({
  kind: z.literal("planner").optional(),
});

const transferPanelConfigSchema = z.strictObject({
  kind: z.literal("transfer").optional(),
});

const panelBase = {
  id: z.string().min(1),
  title: z.string().min(1),
};

export const panelInstanceSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...panelBase,
    type: z.literal("welcome"),
    config: welcomePanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("notes"),
    config: notesPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("browser"),
    config: browserPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("review"),
    config: reviewPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("history"),
    config: historyPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("statistics"),
    config: statisticsPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("settings"),
    config: settingsPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("weighted"),
    config: weightedPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("planner"),
    config: plannerPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("transfer"),
    config: transferPanelConfigSchema,
  }),
]);

export type PanelInstance = z.infer<typeof panelInstanceSchema>;
export type PanelType = PanelInstance["type"];

export const layoutSchema = z.strictObject({
  version: z.literal(LAYOUT_VERSION),
  panels: z.array(panelInstanceSchema).min(1),
  activePanelId: z.string().nullable(),
  dockview: z.unknown(),
  shell: z.strictObject({
    activity: activitySchema,
    sidebarOpen: z.boolean(),
  }),
});

export type Layout = z.infer<typeof layoutSchema>;

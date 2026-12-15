import { z } from "zod";

export const LAYOUT_VERSION = 12 as const;

export const DEFAULT_SIDEBAR_WIDTH = 310;
export const DEFAULT_SECONDARY_SIDEBAR_WIDTH = 280;

/**
 * Narrow enough that only the deck-name column fits; the table's count columns
 * drop one at a time as the sidebar narrows (see `shell/deckColumns.ts`).
 * The 160px floor leaves room for the icon rail plus a compact sidebar on
 * small windows; long deck and tag names truncate with their tooltip intact.
 */
export const MIN_SIDEBAR_WIDTH = 160;
export const MIN_SECONDARY_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 600;

export const deckColumnsSchema = z.strictObject({
  new: z.boolean(),
  learn: z.boolean(),
  due: z.boolean(),
});

export type DeckColumns = z.infer<typeof deckColumnsSchema>;

export const DEFAULT_DECK_COLUMNS: DeckColumns = {
  new: true,
  learn: true,
  due: true,
};

export function clampSidebarWidth(
  width: number,
  min = MIN_SIDEBAR_WIDTH,
): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(min, Math.round(width)));
}

export const sidebarWidthSchema = z
  .number()
  .int()
  .min(MIN_SIDEBAR_WIDTH)
  .max(MAX_SIDEBAR_WIDTH);

export const secondarySidebarWidthSchema = z
  .number()
  .int()
  .min(MIN_SECONDARY_SIDEBAR_WIDTH)
  .max(MAX_SIDEBAR_WIDTH);

export const ACTIVITY_IDS = [
  "home",
  "browse",
  "decks",
  "review",
  "statistics",
  "graphics",
  "simulation",
  "exam",
  "noteTypes",
  "documents",
  "recycleBin",
] as const;
export const activitySchema = z.enum(ACTIVITY_IDS);
export type ActivityId = z.infer<typeof activitySchema>;

const welcomePanelConfigSchema = z.strictObject({
  kind: z.literal("welcome").optional(),
});

const notesPanelConfigSchema = z.strictObject({
  kind: z.literal("notes").optional(),
  deckId: z.string().uuid().nullable().optional(),
  noteId: z.string().uuid().nullable().optional(),
});

const browserPanelConfigSchema = z.strictObject({
  kind: z.literal("browser").optional(),
});

const browsePanelConfigSchema = z.strictObject({
  kind: z.literal("browse").optional(),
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

const graphicsStatisticsPanelConfigSchema = z.strictObject({
  kind: z.literal("graphics-statistics").optional(),
});

const fsrsStatsPanelConfigSchema = z.strictObject({
  kind: z.literal("fsrs-stats").optional(),
});

const settingsPanelConfigSchema = z.strictObject({
  kind: z.literal("settings").optional(),
});

const weightedPanelConfigSchema = z.strictObject({
  kind: z.literal("weighted").optional(),
});

const transferPanelConfigSchema = z.strictObject({
  kind: z.literal("transfer").optional(),
  deckId: z.string().uuid().nullable().optional(),
});

const deckSummaryPanelConfigSchema = z.strictObject({
  kind: z.literal("deck-summary").optional(),
  deckId: z.string().uuid().nullable().optional(),
});

const noteTypesPanelConfigSchema = z.strictObject({
  kind: z.literal("note-types").optional(),
});

const deckOptionsPanelConfigSchema = z.strictObject({
  kind: z.literal("deck-options").optional(),
  deckId: z.string().uuid().nullable().optional(),
});

const overviewPanelConfigSchema = z.strictObject({
  kind: z.literal("overview").optional(),
});

const assistantInboxPanelConfigSchema = z.strictObject({
  kind: z.literal("assistant-inbox").optional(),
  batchId: z.string().uuid().nullable().optional(),
});

const relatedNotesPanelConfigSchema = z.strictObject({
  kind: z.literal("related-notes").optional(),
  noteId: z.string().uuid().nullable().optional(),
});

const quickSearchPanelConfigSchema = z.strictObject({
  kind: z.literal("quick-search").optional(),
});

const mediaPanelConfigSchema = z.strictObject({
  kind: z.literal("media").optional(),
});

const simulationPanelConfigSchema = z.strictObject({
  kind: z.literal("simulation").optional(),
});

const revisionSimulatorPanelConfigSchema = z.strictObject({
  kind: z.literal("revision-simulator").optional(),
});

const revisionSchedulerPanelConfigSchema = z.strictObject({
  kind: z.literal("revision-scheduler").optional(),
});

const recycleBinPanelConfigSchema = z.strictObject({
  kind: z.literal("recycle-bin").optional(),
});

const profilesPanelConfigSchema = z.strictObject({
  kind: z.literal("profiles").optional(),
});

const documentsPanelConfigSchema = z.strictObject({
  kind: z.literal("documents").optional(),
  documentId: z.string().uuid().nullable().optional(),
  preview: z.boolean().optional(),
});

const documentsReadPanelConfigSchema = z.strictObject({
  kind: z.literal("documents-read").optional(),
});

const documentsBrowserPanelConfigSchema = z.strictObject({
  kind: z.literal("documents-browser").optional(),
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
    type: z.literal("browse"),
    config: browsePanelConfigSchema,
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
    type: z.literal("graphics-statistics"),
    config: graphicsStatisticsPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("fsrs-stats"),
    config: fsrsStatsPanelConfigSchema,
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
    type: z.literal("transfer"),
    config: transferPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("deck-summary"),
    config: deckSummaryPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("deck-options"),
    config: deckOptionsPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("note-types"),
    config: noteTypesPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("overview"),
    config: overviewPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("assistant-inbox"),
    config: assistantInboxPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("related-notes"),
    config: relatedNotesPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("quick-search"),
    config: quickSearchPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("media"),
    config: mediaPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("simulation"),
    config: simulationPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("revision-simulator"),
    config: revisionSimulatorPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("revision-scheduler"),
    config: revisionSchedulerPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("recycle-bin"),
    config: recycleBinPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("profiles"),
    config: profilesPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("documents"),
    config: documentsPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("documents-read"),
    config: documentsReadPanelConfigSchema,
  }),
  z.strictObject({
    ...panelBase,
    type: z.literal("documents-browser"),
    config: documentsBrowserPanelConfigSchema,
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
    sidebarWidth: sidebarWidthSchema,
    secondarySidebarOpen: z.boolean(),
    secondarySidebarWidth: secondarySidebarWidthSchema,
    deckColumns: deckColumnsSchema,
  }),
});

export type Layout = z.infer<typeof layoutSchema>;

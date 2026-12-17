/**
 * Which FSRS Helper-style scheduling tools and scopes are allowed.
 *
 * This is a per-browser profile preference: it gates the UI, not the
 * scheduler. The actual actions will read the same values so a scope that is
 * turned off cannot be invoked from a menu.
 */

import { onProfileScopeChange, profileStorage } from "./profileStorage";

export const SCHEDULING_TOOL_IDS = [
  "reschedule",
  "postpone",
  "advance",
  "schedule-break",
  "load-balance",
  "easy-days",
  "disperse-siblings",
  "flatten",
  "remedy-hard-misuse",
  "reset",
  "steps-stats",
] as const;

export type SchedulingToolId = (typeof SCHEDULING_TOOL_IDS)[number];

export const SCHEDULING_TOOL_LABELS: Record<SchedulingToolId, string> = {
  reschedule: "Reschedule cards",
  postpone: "Postpone due cards",
  advance: "Advance undue cards",
  "schedule-break": "Schedule a break",
  "load-balance": "Balance load during rescheduling",
  "easy-days": "Less Anki on easy days",
  "disperse-siblings": "Disperse siblings",
  flatten: "Flatten future due cards",
  "remedy-hard-misuse": "Remedy hard misuse",
  reset: "Reset custom data or manual records",
  "steps-stats": "Steps stats",
};

/**
 * Tools whose behaviour is not integrated yet. They are visible in Settings so
 * the scope is recorded, but their checkbox is disabled until the matching
 * characteristic lands.
 */
export const PLANNED_SCHEDULING_TOOLS: ReadonlySet<SchedulingToolId> = new Set(
  SCHEDULING_TOOL_IDS.filter(
    (id) => id !== "reschedule" && id !== "steps-stats",
  ),
);

export const SCHEDULING_SCOPE_IDS = [
  "selected",
  "deck",
  "collection",
  "recent",
] as const;

export type SchedulingScopeId = (typeof SCHEDULING_SCOPE_IDS)[number];

export const SCHEDULING_SCOPE_LABELS: Record<SchedulingScopeId, string> = {
  selected: "Selected cards",
  deck: "One deck and its subdecks",
  collection: "Whole collection",
  recent: "Cards reviewed in the last N days",
};

/**
 * Scopes whose behaviour is not integrated yet. They stay in the preference
 * model so saved values survive, but Settings hides them until the matching
 * tool reads the scope; only ``selected`` gates a native action today.
 */
export const PLANNED_SCHEDULING_SCOPES: ReadonlySet<SchedulingScopeId> = new Set(
  SCHEDULING_SCOPE_IDS.filter((id) => id !== "selected"),
);

export interface SchedulingToolsPreferences {
  scopes: Record<SchedulingScopeId, boolean>;
  recentDays: number;
  tools: Record<SchedulingToolId, boolean>;
  rescheduleOptions: {
    loadBalance: boolean;
    easyDays: boolean;
    threshold: boolean;
    includeManualDue: boolean;
  };
}

export const SCHEDULING_TOOLS_STORAGE = "fsrs-cards.scheduling-tools.v1";

export const DEFAULT_SCHEDULING_TOOLS: SchedulingToolsPreferences = {
  scopes: {
    selected: true,
    deck: false,
    collection: false,
    recent: false,
  },
  recentDays: 7,
  tools: {
    reschedule: true,
    postpone: false,
    advance: false,
    "schedule-break": false,
    "load-balance": false,
    "easy-days": false,
    "disperse-siblings": false,
    flatten: false,
    "remedy-hard-misuse": false,
    reset: false,
    "steps-stats": false,
  },
  rescheduleOptions: {
    loadBalance: false,
    easyDays: false,
    threshold: false,
    includeManualDue: false,
  },
};

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function clampDays(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_SCHEDULING_TOOLS.recentDays;
  }
  return Math.max(1, Math.min(365, Math.round(value)));
}

export function normalizeSchedulingTools(
  value: unknown,
): SchedulingToolsPreferences {
  const record =
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const scopesRecord =
    record.scopes !== null && typeof record.scopes === "object"
      ? (record.scopes as Record<string, unknown>)
      : {};
  const toolsRecord =
    record.tools !== null && typeof record.tools === "object"
      ? (record.tools as Record<string, unknown>)
      : {};
  const optionsRecord =
    record.rescheduleOptions !== null &&
    typeof record.rescheduleOptions === "object"
      ? (record.rescheduleOptions as Record<string, unknown>)
      : {};

  const scopes = {} as Record<SchedulingScopeId, boolean>;
  for (const id of SCHEDULING_SCOPE_IDS) {
    scopes[id] = bool(scopesRecord[id], DEFAULT_SCHEDULING_TOOLS.scopes[id]);
  }

  const tools = {} as Record<SchedulingToolId, boolean>;
  for (const id of SCHEDULING_TOOL_IDS) {
    tools[id] = bool(toolsRecord[id], DEFAULT_SCHEDULING_TOOLS.tools[id]);
  }

  return {
    scopes,
    recentDays: clampDays(record.recentDays),
    tools,
    rescheduleOptions: {
      loadBalance: bool(
        optionsRecord.loadBalance,
        DEFAULT_SCHEDULING_TOOLS.rescheduleOptions.loadBalance,
      ),
      easyDays: bool(
        optionsRecord.easyDays,
        DEFAULT_SCHEDULING_TOOLS.rescheduleOptions.easyDays,
      ),
      threshold: bool(
        optionsRecord.threshold,
        DEFAULT_SCHEDULING_TOOLS.rescheduleOptions.threshold,
      ),
      includeManualDue: bool(
        optionsRecord.includeManualDue,
        DEFAULT_SCHEDULING_TOOLS.rescheduleOptions.includeManualDue,
      ),
    },
  };
}

let current: SchedulingToolsPreferences | null = null;
const listeners = new Set<() => void>();

export function loadSchedulingTools(): SchedulingToolsPreferences {
  try {
    const raw = profileStorage()?.getItem(SCHEDULING_TOOLS_STORAGE);
    if (!raw) {
      return DEFAULT_SCHEDULING_TOOLS;
    }
    return normalizeSchedulingTools(JSON.parse(raw));
  } catch {
    return DEFAULT_SCHEDULING_TOOLS;
  }
}

export function getSchedulingTools(): SchedulingToolsPreferences {
  current ??= loadSchedulingTools();
  return current;
}

export function saveSchedulingTools(
  next: SchedulingToolsPreferences,
): SchedulingToolsPreferences {
  const normalized = normalizeSchedulingTools(next);
  current = normalized;
  try {
    profileStorage()?.setItem(
      SCHEDULING_TOOLS_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the panel still reacts for this mount.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeSchedulingTools(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

onProfileScopeChange(() => {
  current = null;
});

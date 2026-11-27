/**
 * Pure model for the Browse row context menu.
 *
 * The menu's items depend only on the current selection, so the labels, the
 * enabled states, the flag checks, and the menu focus rules are all computed
 * here and unit tested without rendering.
 */

import {
  AD_HOC_REVIEW_MODE_INFOS,
  type AdHocReviewMode,
} from "../../shell/adHocReview";
import { FLAG_LABELS } from "./browseUtils";

export type RowMenuView = "main" | "flags" | "export" | "review";

export interface RowMenuContext {
  cardCount: number;
  noteCount: number;
  allSuspended: boolean;
  anySuspended: boolean;
  allBuried: boolean;
  anyBuried: boolean;
  allMarked: boolean;
  commonFlag: number | null;
  anyNonNew: boolean;
  /** The Scheduling tools settings allow a selected-card history reschedule. */
  allowHistoryReschedule?: boolean;
  busy: boolean;
}

const REVIEW_ACTION_BY_MODE: Record<AdHocReviewMode, RowMenuActionId> = {
  standard: "review",
  forced: "review-forced",
  cram: "review-cram",
};

export type RowMenuActionId =
  | "review-menu"
  | "review"
  | "review-forced"
  | "review-cram"
  | "edit"
  | "edit-notes"
  | "change-note-type"
  | "suspend"
  | "unsuspend"
  | "bury"
  | "unbury"
  | "reset"
  | "reschedule"
  | "reschedule-history"
  | "flags"
  | "info"
  | "copy-guid"
  | "copy-card-id"
  | "mark"
  | "copy"
  | "export"
  | "export-notes-table"
  | "export-cards-table"
  | "related"
  | "assistant"
  | "delete"
  | "back"
  | `flag-${number}`;

export interface RowMenuHeading {
  kind: "heading";
  label: string;
}

export interface RowMenuSeparator {
  kind: "separator";
}

export interface RowMenuActionItem {
  kind: "item";
  id: RowMenuActionId;
  label: string;
  disabled: boolean;
  danger?: boolean;
  checked?: boolean;
  flag?: number;
  hint?: string;
  hasSubmenu?: boolean;
}

export type RowMenuItem = RowMenuHeading | RowMenuSeparator | RowMenuActionItem;

function item(
  id: RowMenuActionId,
  label: string,
  patch: Partial<Omit<RowMenuActionItem, "kind" | "id" | "label">> = {},
): RowMenuActionItem {
  return { kind: "item", id, label, disabled: false, ...patch };
}

function countLabel(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** The single flag shared by every selected card, or `null` when mixed/empty. */
export function commonFlag(flags: readonly number[]): number | null {
  if (flags.length === 0) {
    return null;
  }
  const [first] = flags;
  if (first === undefined) {
    return null;
  }
  return flags.every((flag) => flag === first) ? first : null;
}

export function buildRowMenuItems(
  view: RowMenuView,
  context: RowMenuContext,
): RowMenuItem[] {
  const cards = context.cardCount;
  const notes = context.noteCount;
  const busy = context.busy;
  const oneCard = cards === 1;
  const oneNote = notes === 1;

  if (view === "flags") {
    return [
      { kind: "heading", label: "Flag" },
      ...FLAG_LABELS.map((label, flag) =>
        item(`flag-${flag}` as RowMenuActionId, label, {
          flag,
          disabled: busy,
          checked: context.commonFlag === flag,
        }),
      ),
      { kind: "separator" },
      item("back", "‹ Back"),
    ];
  }

  if (view === "export") {
    return [
      { kind: "heading", label: "Export" },
      item("export-notes-table", "Export notes table", { hint: "notes" }),
      item("export-cards-table", "Export cards table", { hint: "notes" }),
      { kind: "separator" },
      item("back", "‹ Back"),
    ];
  }

  if (view === "review") {
    return [
      { kind: "heading", label: "Review" },
      ...AD_HOC_REVIEW_MODE_INFOS.map((info) =>
        item(REVIEW_ACTION_BY_MODE[info.mode], info.label, {
          disabled: busy || cards === 0,
          hint: info.hint,
        }),
      ),
      { kind: "separator" },
      item("back", "‹ Back"),
    ];
  }

  return [
    {
      kind: "heading",
      label: `${countLabel(cards, "card")} · ${countLabel(notes, "note")}`,
    },
    // The primary action on a selection: one Review submenu with the three
    // ad-hoc modes. Suspended and buried cards are skipped by the backend, so
    // an all-excluded selection reports an empty set instead of starting one.
    item("review-menu", "Review", {
      hasSubmenu: true,
      disabled: busy || cards === 0,
    }),
    { kind: "separator" },
    item("edit", "Edit note"),
    item("edit-notes", "Edit in Notes panel", {
      disabled: !oneNote,
      hint: oneNote ? undefined : "one note",
    }),
    item("change-note-type", "Change Note Type…", {
      disabled: busy || notes === 0,
    }),
    { kind: "separator" },
    item("suspend", "Suspend", {
      disabled: busy || cards === 0 || context.allSuspended,
    }),
    item("unsuspend", "Unsuspend", {
      disabled: busy || !context.anySuspended,
    }),
    item("bury", "Bury", {
      disabled: busy || cards === 0 || context.allBuried,
    }),
    item("unbury", "Unbury", { disabled: busy || !context.anyBuried }),
    item("reset", "Reset cards…", { disabled: busy || cards === 0 }),
    item("reschedule", "Reschedule…", {
      disabled: busy || cards === 0 || !context.anyNonNew,
      hint: context.anyNonNew ? undefined : "new cards",
    }),
    ...(context.allowHistoryReschedule
      ? [
          item("reschedule-history", "Reschedule from history…", {
            disabled: busy || cards === 0 || !context.anyNonNew,
            hint: context.anyNonNew ? undefined : "new cards",
          }),
        ]
      : []),
    item("flags", "Flag", {
      hasSubmenu: true,
      disabled: busy || cards === 0,
      hint:
        context.commonFlag === null
          ? cards > 1
            ? "mixed"
            : undefined
          : FLAG_LABELS[context.commonFlag] ?? undefined,
    }),
    item("info", "Card info", { disabled: !oneCard }),
    item("copy-guid", "Copy note GUID", {
      disabled: !oneNote,
      hint: oneNote ? undefined : "one note",
    }),
    item("copy-card-id", "Copy card ID", {
      disabled: !oneCard,
      hint: oneCard ? undefined : "one card",
    }),
    { kind: "separator" },
    item("mark", context.allMarked ? "Unmark notes" : "Mark notes", {
      disabled: busy || notes === 0,
    }),
    item("copy", "Create copy", {
      disabled: busy || !oneNote,
      hint: oneNote ? undefined : "one note",
    }),
    { kind: "separator" },
    item("export", "Export", {
      hasSubmenu: true,
      disabled: busy || notes === 0,
    }),
    item("related", "Find related notes", { disabled: !oneNote }),
    item("assistant", "Ask assistant", { disabled: busy }),
    { kind: "separator" },
    item("delete", `Delete ${countLabel(notes, "note")}…`, {
      danger: true,
      disabled: busy || notes === 0,
    }),
  ];
}

/**
 * The next enabled item index from `from` in `delta` direction, wrapping at the
 * ends and skipping headings, separators, and disabled items.
 */
export function nextEnabledMenuIndex(
  items: readonly RowMenuItem[],
  from: number,
  delta: 1 | -1,
): number {
  const count = items.length;
  if (count === 0) {
    return -1;
  }
  let index = from;
  for (let step = 0; step < count; step += 1) {
    index = (index + delta + count) % count;
    const candidate = items[index];
    if (candidate !== undefined && candidate.kind === "item" && !candidate.disabled) {
      return index;
    }
  }
  return -1;
}

export function firstEnabledMenuIndex(items: readonly RowMenuItem[]): number {
  return items.findIndex(
    (candidate) => candidate.kind === "item" && !candidate.disabled,
  );
}

/**
 * Keep a cursor-anchored menu inside the viewport. A menu that would overflow
 * the bottom flips above the cursor, like a native context menu.
 */
export function clampMenuPosition(input: {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}): { x: number; y: number } {
  const margin = input.margin ?? 8;
  const maxX = Math.max(margin, input.viewportWidth - input.width - margin);
  const maxY = Math.max(margin, input.viewportHeight - input.height - margin);
  const x = Math.min(Math.max(margin, input.x), maxX);
  const flipped = input.y + input.height + margin > input.viewportHeight;
  const y = Math.min(Math.max(margin, flipped ? input.y - input.height : input.y), maxY);
  return { x, y };
}

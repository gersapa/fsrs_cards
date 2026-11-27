/**
 * Pure model for the Browse pane's menu.
 *
 * Labels, enabled/checked states, shortcuts, and submenu contents depend only
 * on the browser's current state, so they are computed here and unit tested;
 * the menu component renders the result and BrowsePanel runs the actions.
 */

import { AD_HOC_REVIEW_MODE_INFOS } from "../../shell/adHocReview";
import {
  BROWSE_COLUMNS,
  FLAG_LABELS,
  type BrowseColumnId,
  type BrowseColumnKey,
  type ImportanceLabelLike,
} from "./browseUtils";
import type { ImportanceTier } from "./importanceDisplay";
import type { SavedSearch } from "./savedSearches";

export type BrowseMenuId =
  | "edit"
  | "view"
  | "notes"
  | "cards"
  | "go"
  | "assistant"
  | "help";

export type BrowseSubmenuId =
  | "saved"
  | "sort"
  | "columns"
  | "layout"
  | "export"
  | "flags"
  | "importance"
  | "retention"
  | "review";

export type BrowseMenuActionId =
  | "undo"
  | "redo"
  | "select-all"
  | "select-matching"
  | "select-none"
  | "invert-selection"
  | "select-notes"
  | "create-filtered-deck"
  | "close-pane"
  | "back"
  | "saved"
  | "sort"
  | "columns"
  | "layout"
  | "export"
  | "flags"
  | "importance"
  | "retention"
  | "importance:note:clear"
  | "importance:card:clear"
  | "filters-toggle"
  | "collapse-sections"
  | "expand-sections"
  | "live-toggle"
  | "match-case-toggle"
  | "filter-pin"
  | "semantic-focus"
  | "semantic-index"
  | "search-save"
  | "search-clear"
  | "search-focus"
  | "sort-reverse"
  | "editor-bottom"
  | "editor-right"
  | "editor-toggle"
  | "editor-window"
  | "editor-detach"
  | "cards-mode"
  | "full-screen"
  | "zoom"
  | "note-add"
  | "note-edit"
  | "note-edit-panel"
  | "note-copy"
  | "tags-add"
  | "tags-remove"
  | "tags-clear-unused"
  | "mark-toggle"
  | "note-suspend"
  | "note-unsuspend"
  | "note-bury"
  | "note-type-change"
  | "note-types-open"
  | "find-duplicates"
  | "find-replace"
  | "export-notes-table"
  | "export-cards-table"
  | "notes-delete"
  | "review"
  | "review-set"
  | "review-set-forced"
  | "review-set-cram"
  | "deck-change"
  | "reschedule"
  | "reschedule-history"
  | "grade-now"
  | "reset-cards"
  | "reposition"
  | "suspend-toggle"
  | "bury-toggle"
  | "card-info"
  | "go-find"
  | "go-filter"
  | "go-card-list"
  | "go-first"
  | "go-prev"
  | "go-next"
  | "go-last"
  | "go-quick-search"
  | "assistant-ask"
  | "assistant-bulk"
  | "assistant-related"
  | "assistant-open"
  | "assistant-inbox"
  | "help-guide"
  | "help-shortcuts"
  | "help-command-palette"
  | `flag:${number}`
  | `importance:note:${ImportanceTier}`
  | `importance:card:${ImportanceTier}`
  | `retention:${number | "inherit"}`
  | `column:${BrowseColumnId}`
  | `sort:${string}`
  | `saved:${string}`;

export interface BrowseMenuHeading {
  kind: "heading";
  label: string;
}

export interface BrowseMenuSeparator {
  kind: "separator";
}

export interface BrowseMenuItem {
  kind: "item";
  id: BrowseMenuActionId;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  radio?: boolean;
  danger?: boolean;
  /** Right-aligned qualifier, e.g. "soon", "80%", "▲". */
  hint?: string;
  /** Tooltip for the item, mainly to explain a disabled entry. */
  description?: string;
  submenu?: BrowseSubmenuId;
  flag?: number;
}

export type BrowseMenuEntry = BrowseMenuHeading | BrowseMenuSeparator | BrowseMenuItem;

export interface BrowseMenu {
  id: BrowseMenuId;
  label: string;
  entries: BrowseMenuEntry[];
}

export interface BrowseMenuContext {
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  rowCount: number;
  total: number;
  cardCount: number;
  noteCount: number;
  allSelected: boolean;
  /** Every card matching the search, not just the visible page, is selected. */
  matchSet?: boolean;
  allSuspended: boolean;
  anySuspended: boolean;
  allBuried: boolean;
  anyBuried: boolean;
  allMarked: boolean;
  commonFlag: number | null;
  anyNonNew: boolean;
  /** The Scheduling tools settings allow a selected-card history reschedule. */
  allowHistoryReschedule?: boolean;
  /** Any grammar or meaning layer is active (or a pin exists). */
  hasQuery: boolean;
  /** The working fields have text; a pin alone does not count. */
  hasWorkingQuery: boolean;
  liveSearch: boolean;
  matchCase: boolean;
  /** The pin holds a grammar, a meaning, or both. */
  pinnedSearchActive: boolean;
  /** The applied RSD target day, or null when none is applied. */
  rsdDate?: string | null;
  /** A meaning is active and the model is available. */
  semanticActive: boolean;
  semanticAvailable: boolean;
  semanticIndexed: number;
  semanticTotal: number;
  indexing: boolean;
  filtersVisible: boolean;
  /** At least one filter-sidebar section is expanded. */
  anySectionExpanded?: boolean;
  /** At least one filter-sidebar section is collapsed. */
  anySectionCollapsed?: boolean;
  editorOpen: boolean;
  editorDock: "bottom" | "right";
  editorNoteId: string | null;
  sort: string;
  direction: "asc" | "desc";
  columns: BrowseColumnKey[];
  savedSearches: SavedSearch[];
  importanceLabels: ImportanceLabelLike[];
  retentionOptions: number[];
  activeImportance: ImportanceTier | null;
  /** The source that produced the row's resolved importance tier. */
  activeImportanceSource?: "card" | "note" | "default" | null;
  activeRetention: number | null;
  hasFocusRow: boolean;
  focusAtStart: boolean;
  focusAtEnd: boolean;
}

export const BROWSE_MENU_LABELS: Record<BrowseMenuId, string> = {
  edit: "Edit",
  view: "View",
  notes: "Notes",
  cards: "Cards",
  go: "Go",
  assistant: "Assistant",
  help: "Help",
};

const SOON = "soon";

function soon(
  id: BrowseMenuActionId,
  label: string,
  description: string,
): BrowseMenuItem {
  return {
    kind: "item",
    id,
    label,
    disabled: true,
    hint: SOON,
    description,
  };
}

function item(
  id: BrowseMenuActionId,
  label: string,
  patch: Partial<Omit<BrowseMenuItem, "kind" | "id" | "label">> = {},
): BrowseMenuItem {
  return { kind: "item", id, label, ...patch };
}

const separator: BrowseMenuSeparator = { kind: "separator" };

function heading(label: string): BrowseMenuHeading {
  return { kind: "heading", label };
}

function counts(context: BrowseMenuContext): string {
  const cards = `${context.cardCount} card${context.cardCount === 1 ? "" : "s"}`;
  const notes = `${context.noteCount} note${context.noteCount === 1 ? "" : "s"}`;
  return `${cards} · ${notes}`;
}

function busy(context: BrowseMenuContext): boolean {
  return context.busy;
}

export function buildBrowseMenus(context: BrowseMenuContext): BrowseMenu[] {
  const idle = !busy(context);
  const cards = context.cardCount;
  const notes = context.noteCount;
  const flagLabel =
    context.commonFlag === null
      ? cards > 1
        ? "mixed"
        : undefined
      : FLAG_LABELS[context.commonFlag];

  return [
    {
      id: "edit",
      label: BROWSE_MENU_LABELS.edit,
      entries: [
        item("undo", context.undoLabel ? `Undo ${context.undoLabel}` : "Undo", {
          shortcut: "Ctrl+Z",
          disabled: !idle || !context.canUndo,
        }),
        item("redo", context.redoLabel ? `Redo ${context.redoLabel}` : "Redo", {
          shortcut: "Ctrl+Shift+Z",
          disabled: !idle || !context.canRedo,
        }),
        separator,
        item("select-all", "Select All (this page)", {
          shortcut: "Ctrl+A",
          disabled: context.rowCount === 0,
        }),
        ...(context.total > context.rowCount && !context.matchSet
          ? [
              item(
                "select-matching",
                `Select All ${context.total} Matching`,
                {
                  disabled: !idle,
                  description:
                    "Selects every matching card across pages; the table keeps showing one page.",
                },
              ),
            ]
          : []),
        item("select-none", "Select None", { disabled: cards === 0 }),
        item("invert-selection", "Invert Selection", {
          shortcut: "Ctrl+Alt+S",
          disabled:
            context.rowCount === 0 || context.matchSet === true,
        }),
        soon(
          "select-notes",
          "Select Notes",
          "Needs a note-level browser mode, which is not implemented.",
        ),
        separator,
        soon(
          "create-filtered-deck",
          "Create Filtered Deck…",
          "Filtered sets need explicit card ids; use Review Set Now instead.",
        ),
        separator,
        item("close-pane", "Close Pane"),
      ],
    },
    {
      id: "view",
      label: BROWSE_MENU_LABELS.view,
      entries: [
        item("filters-toggle", "Toggle Sidebar", {
          checked: context.filtersVisible,
        }),
        item("collapse-sections", "Collapse All Sections", {
          disabled: !idle || !context.anySectionExpanded,
        }),
        item("expand-sections", "Expand All Sections", {
          disabled: !idle || !context.anySectionCollapsed,
        }),
        separator,
        item("live-toggle", "Live Search", { checked: context.liveSearch }),
        item("match-case-toggle", "Match Case", {
          checked: context.matchCase,
        }),
        item(
          "filter-pin",
          context.pinnedSearchActive ? "Unpin Search" : "Pin Search",
          {
            checked: context.pinnedSearchActive,
            disabled: !context.hasQuery && !context.pinnedSearchActive,
          },
        ),
        item("semantic-focus", "Focus Meaning Search", {
          disabled: !context.semanticAvailable,
        }),
        item("semantic-index", "Semantic Index…", {
          disabled: !context.semanticAvailable,
          hint: `${context.semanticIndexed}/${context.semanticTotal}`,
        }),
        item("search-save", "Save Search…", {
          disabled: !context.hasQuery,
        }),
        item("search-clear", "Clear Search", {
          disabled: !context.hasWorkingQuery,
        }),
        item("search-focus", "Focus Search", { shortcut: "Ctrl+F" }),
        separator,
        item("saved", "Saved Searches", {
          submenu: "saved",
          disabled: context.savedSearches.length === 0,
          hint: context.savedSearches.length
            ? String(context.savedSearches.length)
            : undefined,
        }),
        item("sort-reverse", "Reverse Sort Direction", {
          hint: context.direction === "asc" ? "▲" : "▼",
        }),
        item("sort", "Sort By", { submenu: "sort" }),
        item("columns", "Columns", { submenu: "columns" }),
        separator,
        item("layout", "Editor Layout", { submenu: "layout" }),
        item("editor-toggle", "Show Card Editor", {
          checked: context.editorOpen,
        }),
        item("editor-window", "Open Editor in Window", {
          disabled: context.editorNoteId === null || context.matchSet === true,
        }),
        item("editor-detach", "Detach Editor to Notes Pane", {
          disabled: context.editorNoteId === null || context.matchSet === true,
        }),
        separator,
        soon(
          "cards-mode",
          "Cards / Notes Mode",
          "The table is one row per card; a Notes mode is not implemented.",
        ),
        soon("full-screen", "Full Screen", "Not implemented for the workbench pane."),
        soon("zoom", "Zoom", "The workbench does not scale a single pane."),
      ],
    },
    {
      id: "notes",
      label: BROWSE_MENU_LABELS.notes,
      entries: [
        item("note-add", "Add Note…"),
        item("note-edit", "Edit Note", {
          disabled: cards === 0 || context.matchSet === true,
          description: context.matchSet
            ? "Edit a visible page row; a whole-match selection has no single row."
            : undefined,
        }),
        item("note-edit-panel", "Edit in Notes Panel", {
          disabled: notes !== 1 || context.matchSet === true,
        }),
        item("note-copy", "Copy Note", {
          shortcut: "Ctrl+Alt+E",
          disabled: !idle || notes !== 1 || context.matchSet === true,
        }),
        separator,
        item("tags-add", "Add Tags…", {
          shortcut: "Ctrl+Alt+T",
          disabled: !idle || notes === 0,
        }),
        item("tags-remove", "Remove Tags…", {
          shortcut: "Ctrl+Alt+Shift+T",
          disabled: !idle || notes === 0,
        }),
        soon(
          "tags-clear-unused",
          "Clear Unused Tags",
          "Tags are derived from notes; there is no unused-tag store to clear.",
        ),
        item("mark-toggle", context.allMarked ? "Unmark Notes" : "Mark Notes", {
          shortcut: "Ctrl+Alt+K",
          checked: context.allMarked,
          disabled: !idle || notes === 0,
        }),
        separator,
        item("note-suspend", "Suspend Note", {
          disabled: !idle || notes === 0 || context.allSuspended,
        }),
        item("note-unsuspend", "Unsuspend Note", {
          disabled: !idle || !context.anySuspended,
        }),
        item("note-bury", "Bury Note", { disabled: !idle || notes === 0 }),
        separator,
        item("note-type-change", "Change Note Type…", {
          disabled: !idle || notes === 0,
          description:
            "Convert the selected notes to another note type by mapping fields by position.",
        }),
        item("note-types-open", "Manage Note Types…"),
        separator,
        item("export", "Export Notes", { submenu: "export" }),
        separator,
        soon(
          "find-duplicates",
          "Find Duplicates",
          "No duplicate-field search is implemented.",
        ),
        soon(
          "find-replace",
          "Find & Replace…",
          "No bulk field-rewrite endpoint is implemented.",
        ),
        separator,
        item("notes-delete", "Delete Notes…", {
          shortcut: "Delete",
          danger: true,
          disabled: !idle || notes === 0,
        }),
      ],
    },
    {
      id: "cards",
      label: BROWSE_MENU_LABELS.cards,
      entries: [
        heading(counts(context)),
        item("review", "Review", {
          submenu: "review",
          disabled: !idle || cards === 0,
        }),
        separator,
        item("deck-change", "Change Deck…", {
          shortcut: "Ctrl+Alt+D",
          disabled: !idle || notes === 0,
        }),
        item("reschedule", "Reschedule…", {
          shortcut: "Ctrl+Alt+Shift+D",
          disabled: !idle || cards === 0 || !context.anyNonNew,
          hint: context.anyNonNew ? undefined : "new cards",
        }),
        ...(context.allowHistoryReschedule
          ? [
              item("reschedule-history", "Reschedule from History…", {
                disabled: !idle || cards === 0 || !context.anyNonNew,
                hint: context.anyNonNew ? undefined : "new cards",
              }),
            ]
          : []),
        item("reset-cards", "Reset Cards… (Forget)", {
          disabled: !idle || cards === 0,
        }),
        soon(
          "grade-now",
          "Grade Now",
          "Reviews must go through a review session; no direct grade endpoint exists.",
        ),
        soon(
          "reposition",
          "Reposition",
          "New-card ordering is not implemented.",
        ),
        separator,
        item(
          "suspend-toggle",
          context.anySuspended ? "Unsuspend" : "Suspend",
          {
            shortcut: "Ctrl+Alt+J",
            checked: context.allSuspended,
            disabled: !idle || cards === 0,
          },
        ),
        item("bury-toggle", context.anyBuried ? "Unbury" : "Bury", {
          shortcut: "Ctrl+Alt+B",
          checked: context.allBuried,
          disabled: !idle || cards === 0,
        }),
        separator,
        item("flags", "Flag", {
          submenu: "flags",
          hint: flagLabel,
          disabled: !idle || cards === 0,
        }),
        item("importance", "Importance", {
          submenu: "importance",
          disabled: !idle || cards === 0,
          hint:
            context.activeImportance === null ||
            context.activeImportanceSource === "default"
              ? undefined
              : context.activeImportance.toUpperCase(),
        }),
        item("retention", "Retention", {
          submenu: "retention",
          disabled: !idle || cards !== 1 || context.matchSet === true,
          hint:
            context.activeRetention === null
              ? "inherit"
              : `${Math.round(context.activeRetention * 100)}%`,
        }),
        item("card-info", "Card Info", {
          shortcut: "Ctrl+Alt+I",
          disabled: cards !== 1 || context.matchSet === true,
        }),
      ],
    },
    {
      id: "go",
      label: BROWSE_MENU_LABELS.go,
      entries: [
        item("go-find", "Find", { shortcut: "Ctrl+F" }),
        item("go-filter", "Sidebar Filter", { shortcut: "Ctrl+Shift+F" }),
        item("go-card-list", "Card List", {
          shortcut: "Ctrl+Shift+L",
          disabled: context.rowCount === 0,
        }),
        item("go-quick-search", "Quick Search Panel"),
        separator,
        item("go-first", "First Card", {
          shortcut: "Home",
          disabled: context.rowCount === 0,
        }),
        item("go-prev", "Previous Card", {
          disabled: !context.hasFocusRow || context.focusAtStart,
        }),
        item("go-next", "Next Card", {
          disabled: !context.hasFocusRow || context.focusAtEnd,
        }),
        item("go-last", "Last Card", {
          shortcut: "End",
          disabled: context.rowCount === 0,
        }),
      ],
    },
    {
      id: "assistant",
      label: BROWSE_MENU_LABELS.assistant,
      entries: [
        item("assistant-ask", "Ask Assistant", {
          disabled: !idle || (notes === 0 && !context.hasQuery),
        }),
        item("assistant-bulk", "Bulk Edit with Assistant", {
          disabled: !idle || (notes === 0 && !context.hasQuery),
        }),
        item("assistant-related", "Find Related Notes", {
          disabled: !idle || notes !== 1 || context.matchSet === true,
        }),
        separator,
        item("assistant-open", "Open Assistant"),
        item("assistant-inbox", "AI Inbox"),
      ],
    },
    {
      id: "help",
      label: BROWSE_MENU_LABELS.help,
      entries: [
        item("help-guide", "Browse Guide", { shortcut: "Ctrl+Alt+H" }),
        item("help-shortcuts", "Keyboard Shortcuts…"),
        item("help-command-palette", "Command Palette", {
          shortcut: "Ctrl+K",
        }),
      ],
    },
  ];
}

const REVIEW_ACTION_BY_MODE = {
  standard: "review-set",
  forced: "review-set-forced",
  cram: "review-set-cram",
} as const;

export function buildSubmenuEntries(
  submenu: BrowseSubmenuId,
  context: BrowseMenuContext,
): BrowseMenuEntry[] {
  switch (submenu) {
    case "review":
      return AD_HOC_REVIEW_MODE_INFOS.map((info) =>
        item(REVIEW_ACTION_BY_MODE[info.mode], info.label, {
          disabled: context.busy || context.cardCount === 0,
          hint: info.hint,
          description: info.description,
        }),
      );
    case "saved":
      return context.savedSearches.length === 0
        ? [heading("No saved searches yet")]
        : context.savedSearches.map((search) =>
            item(`saved:${search.name}` as BrowseMenuActionId, search.name, {
              checked: false,
              description: [
                search.query,
                search.semantic ? `meaning: ${search.semantic}` : "",
              ]
                .filter(Boolean)
                .join(" · "),
            }),
          );
    case "sort": {
      const entries = BROWSE_COLUMNS.filter(
        (column) => column.sort !== undefined,
      ).map((column) =>
        item(`sort:${column.sort}` as BrowseMenuActionId, column.label, {
          checked: context.sort === column.sort,
          hint:
            context.sort === column.sort
              ? context.direction === "asc"
                ? "▲"
                : "▼"
              : undefined,
          radio: true,
        }),
      );
      if (context.semanticActive) {
        entries.unshift(
          item("sort:relevance" as BrowseMenuActionId, "Match", {
            checked: context.sort === "relevance",
            hint:
              context.sort === "relevance"
                ? context.direction === "asc"
                  ? "▲"
                  : "▼"
                : undefined,
            radio: true,
          }),
        );
      }
      if (context.rsdDate && context.columns.includes("rsd")) {
        entries.push(
          item(
            "sort:ascending_rsd" as BrowseMenuActionId,
            "RSD ascending",
            {
              checked: context.sort === "ascending_rsd",
              hint:
                context.sort === "ascending_rsd" ? "▲" : undefined,
              radio: true,
            },
          ),
          item(
            "sort:descending_rsd" as BrowseMenuActionId,
            "RSD descending",
            {
              checked: context.sort === "descending_rsd",
              hint:
                context.sort === "descending_rsd" ? "▼" : undefined,
              radio: true,
            },
          ),
        );
      }
      return entries;
    }
    case "columns":
      return BROWSE_COLUMNS.map((column) =>
        item(`column:${column.id}` as BrowseMenuActionId, column.label, {
          checked: context.columns.includes(column.id),
        }),
      );
    case "layout":
      return [
        item("editor-bottom", "Bottom", {
          checked: context.editorDock === "bottom",
          radio: true,
        }),
        item("editor-right", "Right", {
          checked: context.editorDock === "right",
          radio: true,
        }),
      ];
    case "export":
      return [
        item("export-notes-table", "Export notes table"),
        item("export-cards-table", "Export cards table"),
      ];
    case "flags":
      return FLAG_LABELS.map((label, flag) =>
        item(`flag:${flag}` as BrowseMenuActionId, label, {
          flag,
          radio: true,
          checked: context.commonFlag === flag,
        }),
      );
    case "importance": {
      const tiers = [...context.importanceLabels].sort(
        (left, right) => right.value - left.value,
      );
      const noteActive = context.activeImportanceSource === "note";
      const cardActive = context.activeImportanceSource === "card";
      return [
        heading("Note importance"),
        ...tiers.map((label) =>
          item(
            `importance:note:${label.tier}` as BrowseMenuActionId,
            `${label.tier.toUpperCase()} — ${label.label}`,
            {
              radio: true,
              checked: noteActive && context.activeImportance === label.tier,
              hint: label.value.toFixed(1),
              description:
                "Sets the note's tier; all sibling cards inherit it.",
            },
          ),
        ),
        item("importance:note:clear", "Clear note tier", {
          description:
            "Remove the note tier; cards fall back to the c default.",
        }),
        separator,
        heading("Card importance"),
        ...tiers.map((label) =>
          item(
            `importance:card:${label.tier}` as BrowseMenuActionId,
            `${label.tier.toUpperCase()} — ${label.label}`,
            {
              radio: true,
              checked: cardActive && context.activeImportance === label.tier,
              hint: label.value.toFixed(1),
              description:
                "Overrides the note tier on the selected cards only.",
            },
          ),
        ),
        item("importance:card:clear", "Clear card overrides", {
          description:
            "Remove the selected cards' overrides; they inherit the note tier or the c default.",
        }),
      ];
    }
    case "retention":
      return [
        item("retention:inherit", "Inherit", {
          radio: true,
          checked: context.activeRetention === null,
        }),
        ...[...context.retentionOptions]
          .sort((left, right) => left - right)
          .map((value) =>
            item(
              `retention:${value}` as BrowseMenuActionId,
              `${Math.round(value * 100)}%`,
              {
                radio: true,
                checked:
                  context.activeRetention !== null &&
                  Math.abs(context.activeRetention - value) < 1e-6,
              },
            ),
          ),
      ];
  }
}

export function firstEnabledIndex(entries: readonly BrowseMenuEntry[]): number {
  return entries.findIndex(
    (entry) => entry.kind === "item" && !entry.disabled,
  );
}

export function nextEnabledIndex(
  entries: readonly BrowseMenuEntry[],
  from: number,
  delta: 1 | -1,
): number {
  const count = entries.length;
  if (count === 0) {
    return -1;
  }
  let index = from;
  for (let step = 0; step < count; step += 1) {
    index = (index + delta + count) % count;
    const candidate = entries[index];
    if (
      candidate !== undefined &&
      candidate.kind === "item" &&
      !candidate.disabled
    ) {
      return index;
    }
  }
  return -1;
}

/**
 * Profile-local Transfer import behavior.
 *
 * Only reusable choices are remembered. Destination decks, tag text, note
 * mappings, note-type picks, and source text stay per-run.
 */

import { profileStorage } from "../../shell/profileStorage";
import type {
  ArchiveMode,
  ExistingNotes,
  HtmlMode,
  ImportanceTier,
  MatchScope,
  UpdateCondition,
  UworldTypeMode,
} from "./import/importModel";

export const TRANSFER_BEHAVIOR_KEY = "fsrs-cards.transfer.behavior.v1";

export interface TransferBehavior {
  csvFirstRowHeader: boolean;
  csvHtmlMode: HtmlMode;
  csvExistingNotes: ExistingNotes;
  csvCreateMissingDecks: boolean;
  csvMatchScope: MatchScope;
  defaultImportance: ImportanceTier;
  defaultRetention: string;
  archiveMode: ArchiveMode;
  includeLearningProgress: boolean;
  notesUpdate: UpdateCondition;
  noteTypesUpdate: UpdateCondition;
  uworldNoteTypeMode: UworldTypeMode;
}

export const DEFAULT_TRANSFER_BEHAVIOR: TransferBehavior = {
  csvFirstRowHeader: true,
  csvHtmlMode: "auto",
  csvExistingNotes: "update",
  csvCreateMissingDecks: true,
  csvMatchScope: "notetype",
  defaultImportance: "c",
  defaultRetention: "",
  archiveMode: "auto",
  includeLearningProgress: true,
  notesUpdate: "newer",
  noteTypesUpdate: "newer",
  uworldNoteTypeMode: "embedded",
};

const EXISTING_NOTES: readonly ExistingNotes[] = [
  "update",
  "preserve",
  "duplicate",
];
const MATCH_SCOPES: readonly MatchScope[] = ["notetype", "notetype_and_deck"];
const HTML_MODES: readonly HtmlMode[] = ["auto", "on", "off"];
const ARCHIVE_MODES: readonly ArchiveMode[] = ["auto", "restore", "merge"];
const UPDATE_CONDITIONS: readonly UpdateCondition[] = [
  "newer",
  "always",
  "never",
];
const UWORLD_TYPE_MODES: readonly UworldTypeMode[] = ["embedded", "existing"];

const listeners = new Set<() => void>();

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(
    value,
  )
    ? (value as T)
    : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

const IMPORTANCE_TIERS: readonly ImportanceTier[] = ["a", "b", "c"];

function importance(value: unknown): ImportanceTier {
  if (
    typeof value === "string" &&
    (IMPORTANCE_TIERS as readonly string[]).includes(value)
  ) {
    return value as ImportanceTier;
  }
  // Legacy profiles stored 1–5; map the old 1–3 range onto a/b/c.
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 3) {
    return IMPORTANCE_TIERS[value - 1]!;
  }
  return DEFAULT_TRANSFER_BEHAVIOR.defaultImportance;
}

function retention(value: unknown): string {
  return typeof value === "string" && value.length <= 16
    ? value
    : DEFAULT_TRANSFER_BEHAVIOR.defaultRetention;
}

export function normalizeTransferBehavior(
  value: unknown,
): TransferBehavior {
  const raw =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    csvFirstRowHeader: bool(
      raw.csvFirstRowHeader,
      DEFAULT_TRANSFER_BEHAVIOR.csvFirstRowHeader,
    ),
    csvHtmlMode: pick(
      raw.csvHtmlMode,
      HTML_MODES,
      DEFAULT_TRANSFER_BEHAVIOR.csvHtmlMode,
    ),
    csvExistingNotes: pick(
      raw.csvExistingNotes,
      EXISTING_NOTES,
      DEFAULT_TRANSFER_BEHAVIOR.csvExistingNotes,
    ),
    csvCreateMissingDecks: bool(
      raw.csvCreateMissingDecks,
      DEFAULT_TRANSFER_BEHAVIOR.csvCreateMissingDecks,
    ),
    csvMatchScope: pick(
      raw.csvMatchScope,
      MATCH_SCOPES,
      DEFAULT_TRANSFER_BEHAVIOR.csvMatchScope,
    ),
    defaultImportance: importance(
      raw.defaultImportance ?? raw.defaultPriority,
    ),
    defaultRetention: retention(raw.defaultRetention),
    archiveMode: pick(
      raw.archiveMode,
      ARCHIVE_MODES,
      DEFAULT_TRANSFER_BEHAVIOR.archiveMode,
    ),
    includeLearningProgress: bool(
      raw.includeLearningProgress,
      DEFAULT_TRANSFER_BEHAVIOR.includeLearningProgress,
    ),
    notesUpdate: pick(
      raw.notesUpdate,
      UPDATE_CONDITIONS,
      DEFAULT_TRANSFER_BEHAVIOR.notesUpdate,
    ),
    noteTypesUpdate: pick(
      raw.noteTypesUpdate,
      UPDATE_CONDITIONS,
      DEFAULT_TRANSFER_BEHAVIOR.noteTypesUpdate,
    ),
    uworldNoteTypeMode: pick(
      raw.uworldNoteTypeMode,
      UWORLD_TYPE_MODES,
      DEFAULT_TRANSFER_BEHAVIOR.uworldNoteTypeMode,
    ),
  };
}

export function loadTransferBehavior(
  storage: Storage | null = profileStorage(),
): TransferBehavior {
  try {
    const raw = storage?.getItem(TRANSFER_BEHAVIOR_KEY);
    if (!raw) {
      return DEFAULT_TRANSFER_BEHAVIOR;
    }
    return normalizeTransferBehavior(JSON.parse(raw));
  } catch {
    return DEFAULT_TRANSFER_BEHAVIOR;
  }
}

export function writeTransferBehavior(
  value: TransferBehavior,
  storage: Storage | null = profileStorage(),
): void {
  try {
    storage?.setItem(
      TRANSFER_BEHAVIOR_KEY,
      JSON.stringify(normalizeTransferBehavior(value)),
    );
  } catch {
    // Private windows can refuse storage; the in-memory state remains.
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeTransferBehavior(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

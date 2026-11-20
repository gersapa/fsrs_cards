import type { ExportScope, FszExportMode } from "@fsrs-cards/api-client";

/**
 * Transient export intent handed from another pane (the deck tree, Browser, or
 * note editor) to the Transfer panel. It is deliberately not part of the
 * persisted layout config, so reopening a layout never restores a stale export
 * scope.
 */
export type TransferExportFormat = "fsz" | "fszd" | "notes" | "cards" | "fszc";

export interface TransferExportRequest {
  format: TransferExportFormat;
  /** Scope to preselect. The format decides which scope kinds it accepts. */
  scope?: ExportScope;
  mode?: FszExportMode;
}

export type TransferExportIntent =
  | TransferExportRequest
  | {
      format: "json";
      scopeKind: "collection" | "deck" | "deck_subtrees";
      deckId?: string;
    }
  | {
      format: "csv";
      sourceKind: "search" | "notes";
    };

let pendingIntent: TransferExportIntent | null = null;

export function setPendingExportIntent(intent: TransferExportIntent): void {
  pendingIntent = intent;
}

export function takePendingExportIntent(): TransferExportIntent | null {
  const intent = pendingIntent;
  pendingIntent = null;
  return intent;
}

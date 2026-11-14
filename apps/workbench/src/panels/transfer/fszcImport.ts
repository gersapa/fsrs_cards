import type { ImportReport } from "@fsrs-cards/api-client";

const MAX_ISSUES = 100;

/** Combine per-container reports for a multi-file specialized import. */
export function mergeImportReports(
  current: ImportReport | null,
  next: ImportReport,
): ImportReport {
  if (!current) {
    return next;
  }
  const errors = [...(current.errors ?? []), ...(next.errors ?? [])].slice(
    0,
    MAX_ISSUES,
  );
  const warnings = [
    ...(current.warnings ?? []),
    ...(next.warnings ?? []),
  ].slice(0, MAX_ISSUES);
  const errorsTotal =
    (current.errors_total ?? 0) + (next.errors_total ?? 0);
  const counts: Record<string, number> = { ...(current.counts ?? {}) };
  for (const [key, value] of Object.entries(next.counts ?? {})) {
    counts[key] = (counts[key] ?? 0) + value;
  }
  return {
    ...next,
    added: (current.added ?? 0) + (next.added ?? 0),
    updated: (current.updated ?? 0) + (next.updated ?? 0),
    unchanged: (current.unchanged ?? 0) + (next.unchanged ?? 0),
    ignored: (current.ignored ?? 0) + (next.ignored ?? 0),
    skipped: (current.skipped ?? 0) + (next.skipped ?? 0),
    total_rows: (current.total_rows ?? 0) + (next.total_rows ?? 0),
    cancelled: Boolean(current.cancelled || next.cancelled),
    counts,
    errors,
    warnings,
    errors_total: errorsTotal,
    errors_truncated: errorsTotal > errors.length,
  };
}

export function importedNoteCount(report: ImportReport | null): number {
  return (report?.added ?? 0) + (report?.updated ?? 0);
}

export function truncateText(value: string, limit = 240): string {
  return value.length <= limit ? value : `${value.slice(0, limit)}…`;
}

import type { ImportReport } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { exportedFileNotice } from "../../../platform/saveLocation";
import { usePlatform, useServices } from "../../../shell/PanelServicesContext";
import { useSemanticIndex } from "../../../shell/SemanticIndexProvider";
import { formatCount } from "../export/exportModel";
import styles from "../TransferPanel.module.css";

type ImportGroup = NonNullable<
  NonNullable<ImportReport["groups"]>["new"]
>;

interface ImportResultProps {
  report: ImportReport;
  onReview(): void;
}

type GroupKey = "new" | "updated" | "skipped" | "failed";

const GROUP_ORDER: readonly GroupKey[] = [
  "new",
  "updated",
  "skipped",
  "failed",
];

const GROUP_LABELS: Record<GroupKey, string> = {
  new: "New",
  updated: "Updated",
  skipped: "Skipped",
  failed: "Failed",
};

const FORMAT_LABELS: Record<ImportReport["format"], string> = {
  csv: "CSV/TSV",
  "library-json": "Library JSON",
  fszc: "UWorld container",
  fsz: "Collection archive",
  fszd: "Deck archive",
};

function messageOf(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

function groupCount(
  report: ImportReport,
  groups: ImportReport["groups"],
  key: GroupKey,
): number {
  const exact = groups?.[key]?.count;
  if (exact !== undefined) {
    return exact;
  }
  switch (key) {
    case "new":
      return report.added;
    case "updated":
      return report.updated;
    case "skipped":
      return report.ignored + report.unchanged + report.skipped;
    case "failed":
      return report.errors_total;
  }
}

function detailKey(group: GroupKey, index: number): string {
  return `${group}-${index}`;
}

/**
 * Unified import result: a summary, exact New/Updated/Skipped/Failed groups,
 * the in-memory log, a full-log download, and a Browser handoff for each group.
 */
export function ImportResult({ report, onReview }: ImportResultProps) {
  const { client, events } = useServices();
  const platform = usePlatform();
  const [logBusy, setLogBusy] = useState(false);
  const [logNotice, setLogNotice] = useState<string | null>(null);

  const errors = report.errors ?? [];
  const warnings = report.warnings ?? [];
  const groups = report.groups ?? null;
  const reviewable = report.added + report.updated > 0;
  const counts = report.counts ?? {};
  const semanticIndex = useSemanticIndex();
  const refreshSemanticIndex = useRef(semanticIndex.refresh);
  refreshSemanticIndex.current = semanticIndex.refresh;

  useEffect(() => {
    if (reviewable) {
      void refreshSemanticIndex.current();
    }
  }, [reviewable]);

  const summaryBits = [
    FORMAT_LABELS[report.format] ?? report.format,
    ...(report.mode ? [`${report.mode} mode`] : []),
    ...(counts.records !== undefined
      ? [`${formatCount(counts.records)} records`]
      : []),
    ...(counts.notes !== undefined
      ? [`${formatCount(counts.notes)} notes`]
      : []),
    ...(counts.cards !== undefined
      ? [`${formatCount(counts.cards)} cards`]
      : []),
    ...(report.total_rows > 0
      ? [`${formatCount(report.total_rows)} rows`]
      : []),
  ];
  const mediaBits = [
    ...(counts.media_imported !== undefined
      ? [`${formatCount(counts.media_imported)} added`]
      : []),
    ...(counts.media_reused !== undefined
      ? [`${formatCount(counts.media_reused)} reused`]
      : []),
    ...(counts.media_restored !== undefined
      ? [`${formatCount(counts.media_restored)} restored`]
      : []),
    ...(counts.media_ignored !== undefined
      ? [`${formatCount(counts.media_ignored)} ignored`]
      : []),
    ...(counts.media_invalid !== undefined
      ? [`${formatCount(counts.media_invalid)} invalid`]
      : []),
  ];
  const sourceBits = [
    ...(counts.source_filled !== undefined
      ? [`${formatCount(counts.source_filled)} filled`]
      : []),
    ...(counts.source_replaced !== undefined
      ? [`${formatCount(counts.source_replaced)} replaced`]
      : []),
    ...(counts.source_kept !== undefined
      ? [`${formatCount(counts.source_kept)} kept`]
      : []),
    ...(counts.source_missing !== undefined
      ? [`${formatCount(counts.source_missing)} missing`]
      : []),
  ];
  const importanceBits = [
    ...(counts.importance_reset !== undefined && counts.importance_reset > 0
      ? [`${formatCount(counts.importance_reset)} old priorities reset to c`]
      : []),
    ...(counts.card_importance_ignored !== undefined &&
    counts.card_importance_ignored > 0
      ? [
          `${formatCount(counts.card_importance_ignored)} card importance overrides ignored`,
        ]
      : []),
  ];

  function showGroupInBrowser(group: ImportGroup | undefined) {
    const noteIds = group?.note_ids ?? [];
    if (noteIds.length === 0) {
      return;
    }
    events.emit("browse.notesRequested", {
      noteIds,
      total: Math.max(group?.note_ids_total ?? noteIds.length, noteIds.length),
    });
  }

  async function downloadLog() {
    const reportId = report.report_id;
    if (!reportId || logBusy) {
      return;
    }
    setLogBusy(true);
    setLogNotice(null);
    try {
      const csv = await client.getImportReportLog(reportId);
      const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
      const saved = await platform.saveTextFile(
        `import-log-${stamp}.csv`,
        csv,
        {
          mime: "text/csv",
          description: "FSRS Cards import log",
          extension: "csv",
        },
      );
      setLogNotice(
        saved.saved
          ? exportedFileNotice("“import log”", saved)
          : "Log download cancelled.",
      );
    } catch (caught) {
      setLogNotice(messageOf(caught, "Could not download the import log."));
    } finally {
      setLogBusy(false);
    }
  }

  return (
    <section className={styles.section} data-testid="import-report">
      <div className={styles.sectionHeader}>
        <h2>Import result</h2>
        {report.report_id ? (
          <span className={styles.sectionMeta}>
            {report.report_id.slice(0, 8)}
          </span>
        ) : null}
      </div>

      <div className={styles.summary} data-testid="import-summary">
        <p>{summaryBits.join(" · ")}</p>
        {mediaBits.length > 0 ? (
          <p className={styles.hint} data-testid="import-media-summary">
            Media: {mediaBits.join(", ")}
          </p>
        ) : null}
        {sourceBits.length > 0 ? (
          <p className={styles.hint} data-testid="import-source-summary">
            Source: {sourceBits.join(", ")}
          </p>
        ) : null}
        {importanceBits.length > 0 ? (
          <p className={styles.hint} data-testid="import-importance-summary">
            Importance: {importanceBits.join(", ")}
          </p>
        ) : null}
        {groups ? (
          <p className={styles.hint} data-testid="import-groups">
            {GROUP_ORDER.map((key) => (
              <span key={key}>
                {GROUP_LABELS[key]} {formatCount(groupCount(report, groups, key))}
                {key === GROUP_ORDER[GROUP_ORDER.length - 1] ? "" : " · "}
              </span>
            ))}
          </p>
        ) : null}
      </div>

      {report.cancelled ? (
        <p className={styles.warning} data-testid="import-cancelled">
          {report.rolled_back
            ? "Import cancelled. No changes were made."
            : "Import cancelled. Notes already committed remain."}
        </p>
      ) : null}

      {reviewable &&
      semanticIndex.state.counts.available &&
      semanticIndex.state.buildReason === "backlog" ? (
        <p className={styles.warning} data-testid="import-semantic-index">
          {semanticIndex.state.counts.stale.toLocaleString()} notes are waiting
          for the semantic index.{" "}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() =>
              events.emit("browse.semanticIndexRequested", {})
            }
          >
            Open semantic index
          </button>
        </p>
      ) : null}

      <p className={styles.message}>
        {formatCount(report.added)} added · {formatCount(report.updated)}{" "}
        updated · {formatCount(report.unchanged)} unchanged ·{" "}
        {formatCount(report.ignored)} ignored ·{" "}
        {formatCount(report.skipped)} skipped
      </p>

      {groups ? (
        <div className={styles.groupGrid} data-testid="import-group-grid">
          {GROUP_ORDER.map((key) => {
            const group = groups[key];
            const count = groupCount(report, groups, key);
            const details = group?.details ?? [];
            const noteIds = group?.note_ids ?? [];
            const noteIdsTotal = group?.note_ids_total ?? noteIds.length;
            return (
              <details
                key={key}
                className={styles.groupCard}
                data-testid={`import-group-${key}`}
                open={key === "failed" && count > 0}
              >
                <summary className={styles.groupSummary}>
                  <span>{GROUP_LABELS[key]}</span>
                  <span className={styles.groupCount}>
                    {formatCount(count)}
                  </span>
                </summary>
                {details.length > 0 ? (
                  <div className={styles.detailTableWrap}>
                    <table className={styles.detailTable}>
                      <thead>
                        <tr>
                          <th>Row</th>
                          <th>Note type</th>
                          <th>Deck</th>
                          <th>Code</th>
                          <th>Message</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.map((detail, index) => (
                          <tr key={detailKey(key, index)}>
                            <td>{detail.row ?? ""}</td>
                            <td>{detail.note_type ?? ""}</td>
                            <td title={detail.deck ?? ""}>
                              {detail.deck ?? ""}
                            </td>
                            <td>{detail.code ?? ""}</td>
                            <td title={detail.message ?? ""}>
                              {detail.message ?? ""}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={styles.hint}>
                    No detail rows for this group.
                  </p>
                )}
                {count > details.length ? (
                  <p className={styles.hint}>
                    Showing {formatCount(details.length)} of{" "}
                    {formatCount(count)} rows. Download the full log for the
                    rest.
                  </p>
                ) : null}
                {noteIds.length > 0 ? (
                  <div className={styles.actions}>
                    <button
                      className={styles.ghost}
                      type="button"
                      data-testid={`import-show-${key}`}
                      onClick={() => showGroupInBrowser(group)}
                    >
                      Show in Browser
                    </button>
                    {noteIdsTotal > noteIds.length ? (
                      <span className={styles.hint}>
                        Opens the first {formatCount(noteIds.length)} of{" "}
                        {formatCount(noteIdsTotal)} notes. The full log has the
                        rest.
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </details>
            );
          })}
        </div>
      ) : null}

      {errors.length > 0 ? (
        <details open>
          <summary>
            {formatCount(report.errors_total ?? errors.length)} error
            {(report.errors_total ?? errors.length) === 1 ? "" : "s"}
          </summary>
          <ul className={styles.issues}>
            {errors.slice(0, 50).map((issue, index) => (
              <li key={`${issue.code}-${index}`}>
                {issue.row ? `row ${issue.row}: ` : ""}
                {issue.message}
              </li>
            ))}
          </ul>
          {report.errors_truncated ? (
            <p className={styles.hint}>
              Showing a subset. Download the full log for every row.
            </p>
          ) : null}
        </details>
      ) : null}

      {warnings.length > 0 ? (
        <details>
          <summary>
            {formatCount(warnings.length)} warning
            {warnings.length === 1 ? "" : "s"}
          </summary>
          <ul className={styles.issues}>
            {warnings.slice(0, 50).map((issue, index) => (
              <li key={`${issue.code}-${index}`}>
                {issue.row ? `row ${issue.row}: ` : ""}
                {issue.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className={styles.actions}>
        {report.report_id ? (
          <button
            className={styles.ghost}
            type="button"
            data-testid="import-log-download"
            disabled={logBusy}
            onClick={() => void downloadLog()}
          >
            {logBusy ? "Preparing log…" : "Download full log"}
          </button>
        ) : null}
        {reviewable ? (
          <button
            className={styles.primary}
            data-testid="review-imported"
            type="button"
            onClick={onReview}
          >
            Review these cards
          </button>
        ) : null}
      </div>
      {logNotice ? (
        <p className={styles.hint} data-testid="import-log-notice">
          {logNotice}
        </p>
      ) : null}
    </section>
  );
}

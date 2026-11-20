import type { FileInspectOut } from "@fsrs-cards/api-client";

import { HelpButton } from "../../../shell/HelpButton";
import {
  archiveHasPresets,
  buildPreflightLines,
  formatLabel,
  notesPreview,
  splitSetOf,
  type DetectedImport,
} from "./importModel";
import styles from "../TransferPanel.module.css";

interface PreflightSummaryProps {
  filename: string;
  inspection: FileInspectOut;
  detection: DetectedImport;
  mismatch: boolean;
  mismatchConfirmed: boolean;
  onConfirmMismatch(value: boolean): void;
}

function warningsFor(inspection: FileInspectOut): string[] {
  return (inspection.warnings ?? []).slice(0, 5);
}

export function PreflightSummary({
  filename,
  inspection,
  detection,
  mismatch,
  mismatchConfirmed,
  onConfirmMismatch,
}: PreflightSummaryProps) {
  const lines = buildPreflightLines(inspection);
  const warnings = warningsFor(inspection);
  const set = splitSetOf(inspection);
  const archiveSamples =
    inspection.format === "fsz" || inspection.format === "fszd"
      ? notesPreview(inspection)
      : [];
  const containerSamples =
    inspection.format === "fszc" ? (inspection.samples ?? []).slice(0, 5) : [];

  return (
    <section className={styles.preflight} data-testid="import-preflight">
      <div className={styles.preflightHead}>
        <span className={styles.formatBadge} data-testid="preflight-format">
          {formatLabel(inspection)}
        </span>
        <span className={styles.preflightFile} title={filename}>
          {filename}
        </span>
        {inspection.format !== "csv" ? (
          <span className={styles.hint}>
            {inspection.format === "fszc"
              ? `format v${inspection.format_version}`
              : `schema ${inspection.schema_version}`}
          </span>
        ) : null}
        <HelpButton
          topic="transfer"
          hint="A compact preflight of what the import will read. Extension mismatches warn and require confirmation."
          subject="Import preflight"
        />
      </div>
      <dl className={styles.preflightLines}>
        {lines.map((line) => (
          <div key={line.label} className={styles.preflightLine}>
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>

      {set ? (
        <p className={styles.hint} data-testid="preflight-set">
          Split set “{set.archive_name}” · part {set.part} of {set.part_count}
          {set.part === 1 && set.parts?.length
            ? ` · ${set.parts.length} parts listed`
            : ""}
        </p>
      ) : null}

      {inspection.format === "csv" && inspection.header ? (
        <p className={styles.hint} data-testid="preflight-header-hints">
          Header hints:{" "}
          {[
            inspection.header.note_type
              ? `note type ${inspection.header.note_type}`
              : null,
            inspection.header.deck ? `deck ${inspection.header.deck}` : null,
            (inspection.header.tags ?? []).length
              ? `tags ${(inspection.header.tags ?? []).join(", ")}`
              : null,
            inspection.header.separator_label
              ? `separator ${inspection.header.separator_label}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ") || "none"}
        </p>
      ) : null}

      {inspection.format === "fsz" || inspection.format === "fszd" ? (
        <p className={styles.hint} data-testid="preflight-presets">
          {archiveHasPresets(inspection)
            ? "Deck presets are included; dangling references map to this library's default preset."
            : "This archive has no deck presets; presets map to this library's default."}
        </p>
      ) : null}

      {archiveSamples.length > 0 ? (
        <ul className={styles.sampleList} data-testid="preflight-samples">
          {archiveSamples.map((sample, index) => (
            <li key={index}>
              <strong>{sample.firstField || "(empty first field)"}</strong>
              {sample.noteType ? ` · ${sample.noteType}` : ""}
              {sample.deck ? ` · ${sample.deck}` : ""}
            </li>
          ))}
        </ul>
      ) : null}

      {containerSamples.length > 0 ? (
        <ul className={styles.sampleList} data-testid="preflight-samples">
          {containerSamples.map((sample) => {
            const first =
              sample.fields.front ??
              Object.values(sample.fields).find((value) => value) ??
              "";
            return (
              <li key={sample.record}>
                <strong>{first || "(empty first field)"}</strong>
                <span className={styles.hint}> · record {sample.record}</span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {inspection.format === "fszc" && (inspection.errors ?? []).length > 0 ? (
        <p className={styles.warning} data-testid="preflight-record-errors">
          {inspection.errors?.length} record
          {inspection.errors?.length === 1 ? "" : "s"} will be skipped. First:{" "}
          {inspection.errors?.[0]?.message}
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <ul className={styles.issues} data-testid="preflight-warnings">
          {warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      ) : null}

      {!detection.supported ? (
        <p className={styles.error} role="alert" data-testid="preflight-unsupported">
          {detection.reason}
        </p>
      ) : null}

      {mismatch ? (
        <div className={styles.warningBox} data-testid="preflight-mismatch">
          <p>
            The file’s extension does not match its detected format (
            {formatLabel(inspection)}). The content decides the format.
          </p>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="import-mismatch-confirm"
              checked={mismatchConfirmed}
              onChange={(event) => onConfirmMismatch(event.target.checked)}
            />
            Import this file anyway
          </label>
        </div>
      ) : null}
    </section>
  );
}

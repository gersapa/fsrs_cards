import type { CsvInspectOut } from "@fsrs-cards/api-client";

import { HelpButton } from "../../../shell/HelpButton";
import { MappingPreview } from "../MappingPreview";
import type { ColumnMapping } from "../importMapping";
import {
  displayColumns,
  MAX_DISPLAY_COLUMNS,
  MAX_PREVIEW_TYPES,
  type TypePreviewGroup,
} from "./importModel";
import styles from "../TransferPanel.module.css";

interface FieldMappingSectionProps {
  inspection: CsvInspectOut;
  fieldLabels: string[];
  mixed: boolean;
  groups: TypePreviewGroup[];
  totalTypes: number;
  truncated: boolean;
  partial: boolean;
  singleTypeLabel: string | null;
  singleTypeKnown: boolean;
  mapping: ColumnMapping;
  onChange(mapping: ColumnMapping): void;
}

export function FieldMappingSection({
  inspection,
  fieldLabels,
  mixed,
  groups,
  totalTypes,
  truncated,
  partial,
  singleTypeLabel,
  singleTypeKnown,
  mapping,
  onChange,
}: FieldMappingSectionProps) {
  const columns = displayColumns(inspection);
  const meta =
    inspection.column_count > MAX_DISPLAY_COLUMNS
      ? `Showing ${MAX_DISPLAY_COLUMNS} of ${inspection.column_count} columns`
      : mixed
        ? `${totalTypes} note types · positional fields`
        : `${fieldLabels.length} field${
            fieldLabels.length === 1 ? "" : "s"
          }${singleTypeLabel ? ` · ${singleTypeLabel}` : ""}`;
  return (
    <section className={styles.section} data-testid="field-mapping-section">
      <div className={styles.sectionHeader}>
        <h2>
          Field mapping{" "}
          <HelpButton
            topic="transfer"
            hint="Map each special column and note-type field to a source column. Header names are labels only; without a header the columns are numbered."
            subject="Field mapping"
          />
        </h2>
        <span className={styles.sectionMeta}>{meta}</span>
      </div>
      {mixed ? (
        <p className={styles.hint} data-testid="field-mapping-mixed-hint">
          This file carries multiple note types. Each row uses only the first
          fields of its type, so trailing field columns are empty by design. To
          move a deck with its exact fields, use Deck archive (.fszd) instead.
        </p>
      ) : null}
      {partial ? (
        <p className={styles.hint} data-testid="field-mapping-partial-hint">
          The note-type column has too many distinct values to profile, so the
          preview groups only the sample rows.
        </p>
      ) : null}
      {truncated ? (
        <p className={styles.hint} data-testid="field-mapping-truncated-hint">
          This file declares {totalTypes} note types; the preview shows the
          first {MAX_PREVIEW_TYPES}.
        </p>
      ) : null}
      {!mixed && !singleTypeKnown && singleTypeLabel ? (
        <p className={styles.warning} data-testid="field-mapping-unknown-type">
          The file declares “{singleTypeLabel}”, which is not a note type in
          this profile. Field names stay positional and those rows will fail
          until the type exists.
        </p>
      ) : null}
      <MappingPreview
        columns={columns}
        hasHeader={inspection.has_header}
        fieldLabels={fieldLabels}
        mixed={mixed}
        groups={groups}
        mapping={mapping}
        onChange={onChange}
      />
      {mapping.fieldColumns[0] === null ||
      mapping.fieldColumns[0] === undefined ? (
        <p className={styles.warning}>
          The first note-type field must be mapped before importing.
        </p>
      ) : null}
    </section>
  );
}

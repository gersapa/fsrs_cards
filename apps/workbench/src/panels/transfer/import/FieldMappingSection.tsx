import type { CsvInspectOut } from "@fsrs-cards/api-client";

import { HelpButton } from "../../../shell/HelpButton";
import { MappingPreview } from "../MappingPreview";
import type { ColumnMapping } from "../importMapping";
import { displayColumns, MAX_DISPLAY_COLUMNS } from "./importModel";
import styles from "../TransferPanel.module.css";

interface FieldMappingSectionProps {
  inspection: CsvInspectOut;
  fieldLabels: string[];
  mixed: boolean;
  mapping: ColumnMapping;
  onChange(mapping: ColumnMapping): void;
  rowLimit: number;
}

export function FieldMappingSection({
  inspection,
  fieldLabels,
  mixed,
  mapping,
  onChange,
  rowLimit,
}: FieldMappingSectionProps) {
  const columns = displayColumns(inspection);
  return (
    <section className={styles.section} data-testid="field-mapping-section">
      <div className={styles.sectionHeader}>
        <h2>
          Field mapping{" "}
          <HelpButton
            topic="transfer"
            hint="Regular column N feeds field N of each row's note type. Map the six special columns separately; drag a column or use a selector."
            subject="Field mapping"
          />
        </h2>
        <span className={styles.sectionMeta}>
          {inspection.column_count > MAX_DISPLAY_COLUMNS
            ? `Showing ${MAX_DISPLAY_COLUMNS} of ${inspection.column_count} columns`
            : mixed
              ? "Mixed note types: positional fields"
              : `${fieldLabels.length} field${
                  fieldLabels.length === 1 ? "" : "s"
                }`}
        </span>
      </div>
      {mixed ? (
        <p className={styles.hint} data-testid="field-mapping-mixed-hint">
          This file carries multiple note types. Each row uses only the first
          fields of its type, so trailing field columns are empty by design. To
          move a deck with its exact fields, use Deck archive (.fszd) instead.
        </p>
      ) : null}
      <MappingPreview
        columns={columns}
        preview={inspection.preview}
        fieldLabels={fieldLabels}
        mixed={mixed}
        mapping={mapping}
        onChange={onChange}
        rowLimit={rowLimit}
        maxColumns={MAX_DISPLAY_COLUMNS}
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

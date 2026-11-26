import type { CsvInspectOut } from "@fsrs-cards/api-client";
import { Fragment } from "react";

import {
  assignMappingColumn,
  type ColumnMapping,
  type MappingTarget,
} from "./importMapping";
import type { TypePreviewGroup } from "./import/importModel";
import styles from "./TransferPanel.module.css";

interface MappingTargetView {
  key: string;
  target: MappingTarget;
  label: string;
  required?: boolean;
  special?: boolean;
  position?: number;
}

interface MappingPreviewProps {
  columns: CsvInspectOut["columns"];
  hasHeader: boolean;
  fieldLabels: string[];
  mixed: boolean;
  groups: TypePreviewGroup[];
  mapping: ColumnMapping;
  onChange: (mapping: ColumnMapping) => void;
}

const SPECIAL_TARGETS: MappingTargetView[] = [
  { key: "notetype", target: { kind: "notetype" }, label: "Note type", special: true },
  { key: "deck", target: { kind: "deck" }, label: "Deck", special: true },
  { key: "guid", target: { kind: "guid" }, label: "GUID", special: true },
  { key: "tags", target: { kind: "tags" }, label: "Tags", special: true },
  { key: "importance", target: { kind: "importance" }, label: "Importance", special: true },
  { key: "retention", target: { kind: "retention" }, label: "Retention", special: true },
];

function columnFor(
  mapping: ColumnMapping,
  target: MappingTarget,
): number | null {
  if (target.kind === "field") {
    return mapping.fieldColumns[target.index] ?? null;
  }
  switch (target.kind) {
    case "notetype":
      return mapping.notetypeColumn;
    case "deck":
      return mapping.deckColumn;
    case "guid":
      return mapping.guidColumn;
    case "tags":
      return mapping.tagsColumn;
    case "importance":
      return mapping.importanceColumn;
    case "retention":
      return mapping.retentionColumn;
  }
}

function optionLabel(
  column: CsvInspectOut["columns"][number],
  hasHeader: boolean,
): string {
  const label = column.label.trim();
  return hasHeader && label
    ? `${column.index + 1}. ${label}`
    : `Column ${column.index + 1}`;
}

interface TargetRowProps {
  view: MappingTargetView;
  hasHeader: boolean;
  mapping: ColumnMapping;
  options: CsvInspectOut["columns"];
  onAssign: (target: MappingTarget, column: number | null) => void;
}

function TargetRow({
  view,
  hasHeader,
  mapping,
  options,
  onAssign,
}: TargetRowProps) {
  const column = columnFor(mapping, view.target);
  const label =
    view.special || view.position === undefined
      ? view.label
      : `${view.position + 1}. ${view.label}`;
  return (
    <label
      className={styles.mappingRow}
      data-testid={`mapping-target-${view.key}`}
    >
      <span className={styles.mappingLabel}>
        {label}
        {view.required ? <span className={styles.required}> *</span> : null}
      </span>
      <select
        value={column ?? ""}
        onChange={(event) =>
          onAssign(
            view.target,
            event.target.value === "" ? null : Number(event.target.value),
          )
        }
      >
        <option value="">Not mapped</option>
        {options.map((option) => (
          <option key={option.index} value={option.index}>
            {optionLabel(option, hasHeader)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MappingPreview({
  columns,
  hasHeader,
  fieldLabels,
  mixed,
  groups,
  mapping,
  onChange,
}: MappingPreviewProps) {
  const fieldTargets: MappingTargetView[] = fieldLabels.map(
    (label, index) => ({
      key: `field:${index}`,
      target: { kind: "field", index } as const,
      label,
      required: index === 0,
      position: index,
    }),
  );

  function assign(target: MappingTarget, column: number | null) {
    onChange(assignMappingColumn(mapping, target, column));
  }

  function fieldOptions(target: MappingTarget) {
    if (target.kind !== "field") {
      return columns;
    }
    const current = columnFor(mapping, target);
    return columns.filter(
      (column) =>
        column.index === current ||
        !SPECIAL_TARGETS.some(
          (view) => columnFor(mapping, view.target) === column.index,
        ),
    );
  }

  const mappedTargets = [...SPECIAL_TARGETS, ...fieldTargets].filter(
    (view) => columnFor(mapping, view.target) !== null,
  );
  const targetCount = mappedTargets.length;

  return (
    <div data-testid="field-mapping">
      <p className={styles.hint}>
        Map each target to one source column. Header names are only labels;
        without a header the columns are numbered.
      </p>
      <div className={styles.mappingColumns}>
        <section className={styles.mappingColumn}>
          <h3 className={styles.mappingColumnTitle}>Special columns</h3>
          {SPECIAL_TARGETS.map((view) => (
            <TargetRow
              key={view.key}
              view={view}
              hasHeader={hasHeader}
              mapping={mapping}
              options={columns}
              onAssign={assign}
            />
          ))}
        </section>
        <section className={styles.mappingColumn}>
          <h3 className={styles.mappingColumnTitle}>
            Fields
            <span className={styles.mappingColumnMeta}>
              {mixed ? "positional" : null}
            </span>
          </h3>
          <div className={styles.fieldRows} data-testid="mapping-fields">
            {fieldTargets.map((view) => (
              <TargetRow
                key={view.key}
                view={view}
                hasHeader={hasHeader}
                mapping={mapping}
                options={fieldOptions(view.target)}
                onAssign={assign}
              />
            ))}
          </div>
        </section>
      </div>
      {targetCount > 0 ? (
        <div className={styles.previewWrap} data-testid="mapping-preview-wrap">
          <table className={styles.preview} data-testid="mapping-preview">
            <thead>
              <tr>
                {mappedTargets.map((view, index) => (
                  <th
                    key={view.key}
                    scope="col"
                    className={
                      index === 0 ? styles.previewTargetCell : undefined
                    }
                  >
                    {view.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((group, groupIndex) => (
                <Fragment key={`${group.label}-${groupIndex}`}>
                  {groups.length > 1 ? (
                    <tr className={styles.previewGroupRow}>
                      <th scope="colgroup" colSpan={targetCount}>
                        {group.label}
                        {group.count === null
                          ? ""
                          : ` — ${group.count} row${
                              group.count === 1 ? "" : "s"
                            }`}
                      </th>
                    </tr>
                  ) : null}
                  {group.rows.length === 0 ? (
                    <tr>
                      <td colSpan={targetCount}>No sample row</td>
                    </tr>
                  ) : (
                    group.rows.map((row, rowIndex) => (
                      <tr key={`${group.label}-${groupIndex}-${rowIndex}`}>
                        {mappedTargets.map((view, viewIndex) => {
                          const column = columnFor(mapping, view.target);
                          const value =
                            column === null ? "" : (row[column] ?? "");
                          return (
                            <td
                              key={view.key}
                              title={value}
                              className={
                                viewIndex === 0
                                  ? styles.previewTargetCell
                                  : undefined
                              }
                            >
                              <span className={styles.cellText}>
                                {value || "—"}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.hint}>Map a column to see the preview.</p>
      )}
    </div>
  );
}

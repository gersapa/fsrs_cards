import type { CsvInspectOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import {
  assignMappingColumn,
  assignedColumns,
  type ColumnMapping,
  type MappingTarget,
} from "./importMapping";
import styles from "./TransferPanel.module.css";

interface MappingTargetView {
  key: string;
  target: MappingTarget;
  label: string;
  required?: boolean;
  special?: boolean;
}

interface MappingPreviewProps {
  columns: CsvInspectOut["columns"];
  preview: CsvInspectOut["preview"];
  fieldLabels: string[];
  mixed: boolean;
  mapping: ColumnMapping;
  onChange: (mapping: ColumnMapping) => void;
  rowLimit: number;
  maxColumns: number;
}

function targetsFor(
  fieldLabels: string[],
  mixed: boolean,
): MappingTargetView[] {
  return [
    {
      key: "notetype",
      target: { kind: "notetype" },
      label: "Note type",
      special: true,
    },
    {
      key: "deck",
      target: { kind: "deck" },
      label: "Deck",
      special: true,
    },
    {
      key: "guid",
      target: { kind: "guid" },
      label: "GUID",
      special: true,
    },
    {
      key: "tags",
      target: { kind: "tags" },
      label: "Tags",
      special: true,
    },
    {
      key: "priority",
      target: { kind: "priority" },
      label: "Priority",
      special: true,
    },
    {
      key: "retention",
      target: { kind: "retention" },
      label: "Retention",
      special: true,
    },
    ...fieldLabels.map((label, index) => ({
      key: `field:${index}`,
      target: { kind: "field", index } as const,
      label: mixed ? `Field ${index + 1}` : label,
      required: index === 0,
    })),
  ];
}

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
    case "priority":
      return mapping.priorityColumn;
    case "retention":
      return mapping.retentionColumn;
  }
}

export function MappingPreview({
  columns,
  preview,
  fieldLabels,
  mixed,
  mapping,
  onChange,
  rowLimit,
  maxColumns,
}: MappingPreviewProps) {
  const [dragColumn, setDragColumn] = useState<number | null>(null);
  const visibleColumns = columns.slice(0, maxColumns);
  const targets = targetsFor(fieldLabels, mixed);
  const assigned = assignedColumns(mapping);

  function assign(target: MappingTarget, column: number | null) {
    onChange(assignMappingColumn(mapping, target, column));
  }

  function optionsFor(target: MappingTarget) {
    if (!target || target.kind !== "field") {
      return visibleColumns;
    }
    const current = columnFor(mapping, target);
    return visibleColumns.filter(
      (column) =>
        column.index === current ||
        !targets.some(
          (view) =>
            view.target.kind !== "field" &&
            columnFor(mapping, view.target) === column.index,
        ),
    );
  }

  return (
    <div data-testid="field-mapping">
      <p className={styles.hint}>
        Regular column N feeds field N of each row’s note type. Special
        columns are excluded from the field slots. Header names only suggest
        the mapping; the targets decide the import.
      </p>
      <div className={styles.columnChips} data-testid="mapping-columns">
        {visibleColumns.map((column) => (
          <button
            key={column.index}
            type="button"
            draggable
            data-testid={`mapping-column-${column.index}`}
            className={
              dragColumn === column.index
                ? styles.columnChipDragging
                : styles.columnChip
            }
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(column.index));
              setDragColumn(column.index);
            }}
            onDragEnd={() => setDragColumn(null)}
          >
            <span className={styles.columnNumber}>{column.index + 1}</span>
            <span>{column.label || "(no label)"}</span>
            {assigned.has(column.index) ? (
              <span className={styles.columnAssigned} aria-hidden="true">
                ●
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div className={styles.mappingTargets}>
        {targets.map((view) => {
          const column = columnFor(mapping, view.target);
          return (
            <label
              key={view.key}
              data-testid={`mapping-target-${view.key}`}
              className={
                dragColumn !== null
                  ? styles.dropTargetActive
                  : view.special
                    ? `${styles.dropTarget} ${styles.dropTargetSpecial}`
                    : styles.dropTarget
              }
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragColumn !== null) {
                  assign(view.target, dragColumn);
                }
                setDragColumn(null);
              }}
            >
              {view.label}
              {view.required ? (
                <span className={styles.required}> *</span>
              ) : null}
              <select
                value={column ?? ""}
                onChange={(event) =>
                  assign(
                    view.target,
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                  )
                }
              >
                <option value="">Not mapped</option>
                {optionsFor(view.target).map((option) => (
                  <option key={option.index} value={option.index}>
                    {option.index + 1}: {option.label || "(no label)"}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <div className={styles.previewWrap} data-testid="mapping-preview-wrap">
        <table className={styles.preview} data-testid="mapping-preview">
          <thead>
            <tr>
              {targets.map((view) => (
                <th key={view.key} scope="col">
                  {view.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.slice(0, rowLimit).map((row, rowIndex) => (
              <tr key={`mapped-${rowIndex}`}>
                {targets.map((view) => {
                  const column = columnFor(mapping, view.target);
                  const value =
                    column === null ? "" : row[column] ?? "";
                  return (
                    <td key={view.key} title={value}>
                      <span className={styles.cellText}>{value || "—"}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

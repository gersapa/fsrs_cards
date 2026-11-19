import type { CsvInspectOut, NoteTypeFieldOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import { fieldLabel, type ColumnMapping } from "./importMapping";
import styles from "./TransferPanel.module.css";

type TargetKey =
  | `field:${number}`
  | "guid"
  | "tags"
  | "priority"
  | "retention";

interface Target {
  key: TargetKey;
  label: string;
  required?: boolean;
  fieldIndex?: number;
}

interface MappingPreviewProps {
  inspection: CsvInspectOut;
  fields: NoteTypeFieldOut[];
  mapping: ColumnMapping;
  onChange: (update: Partial<ColumnMapping>) => void;
}

function targetsFor(fields: NoteTypeFieldOut[]): Target[] {
  return [
    ...fields.map((field, index) => ({
      key: `field:${index}` as const,
      label: fieldLabel(field.name),
      required: index === 0,
      fieldIndex: index,
    })),
    { key: "guid", label: "GUID" },
    { key: "tags", label: "Tags" },
    { key: "priority", label: "Priority" },
    { key: "retention", label: "Retention" },
  ];
}

function columnFor(mapping: ColumnMapping, target: Target): number | null {
  if (target.fieldIndex !== undefined) {
    return mapping.fieldColumns[target.fieldIndex] ?? null;
  }
  switch (target.key) {
    case "guid":
      return mapping.guidColumn;
    case "tags":
      return mapping.tagsColumn;
    case "priority":
      return mapping.priorityColumn;
    case "retention":
      return mapping.retentionColumn;
    default:
      return null;
  }
}

export function MappingPreview({
  inspection,
  fields,
  mapping,
  onChange,
}: MappingPreviewProps) {
  const [dragColumn, setDragColumn] = useState<number | null>(null);
  const targets = targetsFor(fields);

  function assign(target: Target, column: number | null) {
    const next: ColumnMapping = {
      ...mapping,
      fieldColumns: [...mapping.fieldColumns],
    };
    if (column !== null) {
      next.fieldColumns = next.fieldColumns.map((value) =>
        value === column ? null : value,
      );
      if (next.guidColumn === column) {
        next.guidColumn = null;
      }
      if (next.tagsColumn === column) {
        next.tagsColumn = null;
      }
      if (next.priorityColumn === column) {
        next.priorityColumn = null;
      }
      if (next.retentionColumn === column) {
        next.retentionColumn = null;
      }
    }
    if (target.fieldIndex !== undefined) {
      next.fieldColumns[target.fieldIndex] = column;
    } else if (target.key === "guid") {
      next.guidColumn = column;
    } else if (target.key === "tags") {
      next.tagsColumn = column;
    } else if (target.key === "priority") {
      next.priorityColumn = column;
    } else if (target.key === "retention") {
      next.retentionColumn = column;
    }
    onChange(next);
  }

  function drop(target: Target) {
    if (dragColumn !== null) {
      assign(target, dragColumn);
    }
    setDragColumn(null);
  }

  return (
    <div data-testid="field-mapping">
      <p className={styles.hint}>
        Drag a file column onto a target, or use the selector. Header names
        only suggest the mapping; the targets decide the import.
      </p>
      <div className={styles.columnChips} data-testid="mapping-columns">
        {inspection.columns.map((column) => (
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
              event.dataTransfer.setData(
                "text/plain",
                String(column.index),
              );
              setDragColumn(column.index);
            }}
            onDragEnd={() => setDragColumn(null)}
          >
            <span className={styles.columnNumber}>{column.index + 1}</span>
            <span>{column.label || "(no label)"}</span>
          </button>
        ))}
      </div>
      <div className={styles.mappingTargets}>
        {targets.map((target) => {
          const column = columnFor(mapping, target);
          return (
            <label
              key={target.key}
              data-testid={`mapping-target-${target.key}`}
              className={
                dragColumn !== null
                  ? styles.dropTargetActive
                  : styles.dropTarget
              }
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                drop(target);
              }}
            >
              {target.label}
              {target.required ? (
                <span className={styles.required}> *</span>
              ) : null}
              <select
                value={column ?? ""}
                onChange={(event) =>
                  assign(
                    target,
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                  )
                }
              >
                <option value="">Not mapped</option>
                {inspection.columns.map((option) => (
                  <option key={option.index} value={option.index}>
                    {option.index + 1}: {option.label || "(no label)"}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <div className={styles.previewWrap}>
        <table className={styles.preview} data-testid="mapping-preview">
          <thead>
            <tr>
              {targets.map((target) => (
                <th key={target.key} scope="col">
                  {target.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {inspection.preview.map((row, rowIndex) => (
              <tr key={`mapped-${rowIndex}`}>
                {targets.map((target) => {
                  const column = columnFor(mapping, target);
                  const value =
                    column === null ? "" : row[column] ?? "";
                  return (
                    <td key={target.key} title={value}>
                      <span className={styles.cellText}>
                        {value || "—"}
                      </span>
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

import type { CsvInspectOut } from "@fsrs-cards/api-client";

import styles from "./TransferPanel.module.css";

function truncate(value: string): string {
  return value.length > 80 ? `${value.slice(0, 80)}…` : value;
}

export function PreviewTable({ inspection }: { inspection: CsvInspectOut }) {
  return (
    <div className={styles.previewWrap}>
      <table className={styles.preview} data-testid="import-preview">
        <thead>
          <tr>
            {inspection.columns.map((column) => (
              <th key={column.index} scope="col">
                <span className={styles.columnNumber}>{column.index + 1}</span>
                <span className={styles.columnLabel}>
                  {column.label || "—"}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inspection.preview.map((row, rowIndex) => (
            <tr key={`row-${rowIndex}`}>
              {inspection.columns.map((column) => {
                const value = row[column.index] ?? "";
                return (
                  <td key={column.index} title={value}>
                    {value ? truncate(value) : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

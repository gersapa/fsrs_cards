import type { CsvInspectOut } from "@fsrs-cards/api-client";

import styles from "./TransferPanel.module.css";

export function PreviewTable({ inspection }: { inspection: CsvInspectOut }) {
  return (
    <div
      className={styles.previewWrap}
      data-testid="import-preview-wrap"
    >
      <table className={styles.preview} data-testid="import-preview">
        <thead>
          <tr>
            {inspection.columns.map((column) => (
              <th key={column.index} scope="col">
                <span className={styles.columnHeader}>
                  <span className={styles.columnNumber}>
                    {column.index + 1}
                  </span>
                  <span className={styles.columnLabel}>
                    {column.label || "—"}
                  </span>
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
  );
}

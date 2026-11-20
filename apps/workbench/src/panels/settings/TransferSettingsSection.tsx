import { useState } from "react";

import {
  TRANSFER_DELIMITER_OPTIONS,
  TRANSFER_IMPORT_DELIMITER_OPTIONS,
  readTransferExportDelimiter,
  readTransferImportDelimiter,
  writeTransferExportDelimiter,
  writeTransferImportDelimiter,
  type TransferDelimiter,
} from "../../transfer/transferPreferences";
import { HelpButton } from "../../shell/HelpButton";
import styles from "./SettingsPanel.module.css";

/** Profile-local defaults for standard CSV/TSV transfers. */
export function TransferSettingsSection() {
  const [importDelimiter, setImportDelimiter] = useState<TransferDelimiter>(
    readTransferImportDelimiter,
  );
  const [exportDelimiter, setExportDelimiter] = useState<TransferDelimiter>(
    readTransferExportDelimiter,
  );

  function changeImport(value: string) {
    const next = value as TransferDelimiter;
    setImportDelimiter(next);
    writeTransferImportDelimiter(next);
  }

  function changeExport(value: string) {
    const next = value as TransferDelimiter;
    setExportDelimiter(next);
    writeTransferExportDelimiter(next);
  }

  return (
    <section className={styles.block} data-testid="transfer-settings">
      <h2>
        Transfer{" "}
        <HelpButton
          topic="transfer"
          subject="Transfer settings"
          hint="Import and export defaults, formats, and archive options."
        />
      </h2>
      <p className={styles.blockHint}>
        Default column separators for Tab/Pipe-delimited import and export.
        Import guesses between Tab and Pipe unless you choose one; each import
        can still override it. Standard export is tab-delimited by default.
        Tag lists always use commas.
      </p>
      <div className={styles.row}>
        <label>
          Import separator
          <select
            data-testid="transfer-import-delimiter"
            value={importDelimiter}
            onChange={(event) => changeImport(event.target.value)}
          >
            {TRANSFER_IMPORT_DELIMITER_OPTIONS.map((option) => (
              <option key={option.value || "guess"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Export separator
          <select
            data-testid="transfer-export-delimiter"
            value={exportDelimiter}
            onChange={(event) => changeExport(event.target.value)}
          >
            {TRANSFER_DELIMITER_OPTIONS.map((option) => (
              <option key={option.value || "none"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={styles.hint}>
        These preferences stay in this browser profile. Specialized .fszc
        containers define their own fields and are not affected.
      </p>
    </section>
  );
}

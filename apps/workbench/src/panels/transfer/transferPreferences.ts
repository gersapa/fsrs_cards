/**
 * Profile-local defaults for the Transfer panel.
 *
 * Separators are UI defaults, not library data: the API always receives an
 * explicit delimiter per import/export. Keeping them in profileStorage avoids
 * a schema migration and lets each desktop profile choose its own.
 */

import { profileStorage } from "../../shell/profileStorage";

export const TRANSFER_IMPORT_DELIMITER_KEY =
  "fsrs-cards.transfer.default-import-delimiter.v1";
export const TRANSFER_EXPORT_DELIMITER_KEY =
  "fsrs-cards.transfer.default-export-delimiter.v1";

const listeners = new Set<() => void>();

export type TransferDelimiter = "" | "\t" | "," | ";" | "|" | ":" | " ";

/** The importer guesses the file's separator unless the profile says otherwise. */
export const DEFAULT_TRANSFER_IMPORT_DELIMITER: TransferDelimiter = "";
/** Standard exports are tab-delimited unless the profile says otherwise. */
export const DEFAULT_TRANSFER_EXPORT_DELIMITER: TransferDelimiter = "\t";

const DELIMITERS: readonly TransferDelimiter[] = [
  "",
  "\t",
  ",",
  ";",
  "|",
  ":",
  " ",
];

export const TRANSFER_DELIMITER_OPTIONS: ReadonlyArray<{
  value: TransferDelimiter;
  label: string;
}> = [
  { value: "\t", label: "Tab" },
  { value: ",", label: "Comma" },
  { value: ";", label: "Semicolon" },
  { value: "|", label: "Pipe" },
  { value: ":", label: "Colon" },
  { value: " ", label: "Space" },
];

export const TRANSFER_IMPORT_DELIMITER_OPTIONS: ReadonlyArray<{
  value: TransferDelimiter;
  label: string;
}> = [
  { value: "", label: "Guess from the file" },
  ...TRANSFER_DELIMITER_OPTIONS,
];

export function isTransferDelimiter(
  value: unknown,
): value is TransferDelimiter {
  return (
    typeof value === "string" &&
    (DELIMITERS as readonly string[]).includes(value)
  );
}

function read(
  key: string,
  fallback: TransferDelimiter,
  storage: Storage | null,
): TransferDelimiter {
  try {
    const stored = storage?.getItem(key);
    return isTransferDelimiter(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

function write(
  key: string,
  value: TransferDelimiter,
  storage: Storage | null,
): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage can be unavailable in a private window; keep the in-memory value.
  }
  for (const listener of listeners) {
    listener();
  }
}

export function readTransferImportDelimiter(
  storage: Storage | null = profileStorage(),
): TransferDelimiter {
  return read(
    TRANSFER_IMPORT_DELIMITER_KEY,
    DEFAULT_TRANSFER_IMPORT_DELIMITER,
    storage,
  );
}

export function writeTransferImportDelimiter(
  value: TransferDelimiter,
  storage: Storage | null = profileStorage(),
): void {
  write(TRANSFER_IMPORT_DELIMITER_KEY, value, storage);
}

export function readTransferExportDelimiter(
  storage: Storage | null = profileStorage(),
): TransferDelimiter {
  return read(
    TRANSFER_EXPORT_DELIMITER_KEY,
    DEFAULT_TRANSFER_EXPORT_DELIMITER,
    storage,
  );
}

export function writeTransferExportDelimiter(
  value: TransferDelimiter,
  storage: Storage | null = profileStorage(),
): void {
  write(TRANSFER_EXPORT_DELIMITER_KEY, value, storage);
}

export function subscribeTransferDelimiters(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_TRANSFER_EXPORT_DELIMITER,
  DEFAULT_TRANSFER_IMPORT_DELIMITER,
  TRANSFER_EXPORT_DELIMITER_KEY,
  TRANSFER_IMPORT_DELIMITER_KEY,
  isTransferDelimiter,
  readTransferExportDelimiter,
  readTransferImportDelimiter,
  subscribeTransferDelimiters,
  writeTransferExportDelimiter,
  writeTransferImportDelimiter,
  type TransferDelimiter,
} from "../src/transfer/transferPreferences";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage: Storage & { values: Map<string, string> } = {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(values.keys())[index] ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
  return storage;
}

describe("transfer preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("guesses import separators and defaults export to a tab", () => {
    expect(DEFAULT_TRANSFER_IMPORT_DELIMITER).toBe("");
    expect(DEFAULT_TRANSFER_EXPORT_DELIMITER).toBe("\t");
    expect(readTransferImportDelimiter(fakeStorage())).toBe("");
    expect(readTransferExportDelimiter(fakeStorage())).toBe("\t");
  });

  it("reads stored values and falls back for invalid ones", () => {
    const storage = fakeStorage({
      [TRANSFER_IMPORT_DELIMITER_KEY]: "|",
      [TRANSFER_EXPORT_DELIMITER_KEY]: "|",
    });
    expect(readTransferImportDelimiter(storage)).toBe("|");
    expect(readTransferExportDelimiter(storage)).toBe("|");

    const invalid = fakeStorage({
      [TRANSFER_IMPORT_DELIMITER_KEY]: "x",
      [TRANSFER_EXPORT_DELIMITER_KEY]: "x",
    });
    expect(readTransferImportDelimiter(invalid)).toBe("");
    expect(readTransferExportDelimiter(invalid)).toBe("\t");
  });

  it("round-trips and notifies subscribers", () => {
    const storage = fakeStorage();
    const listener = vi.fn();
    const unsubscribe = subscribeTransferDelimiters(listener);

    writeTransferImportDelimiter("|", storage);
    writeTransferExportDelimiter("\t", storage);

    expect(storage.values.get(TRANSFER_IMPORT_DELIMITER_KEY)).toBe("|");
    expect(storage.values.get(TRANSFER_EXPORT_DELIMITER_KEY)).toBe("\t");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    writeTransferImportDelimiter("\t", storage);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("recognizes only the supported separators", () => {
    const supported: TransferDelimiter[] = ["", "\t", "|"];
    for (const value of supported) {
      expect(isTransferDelimiter(value)).toBe(true);
    }
    expect(isTransferDelimiter(",")).toBe(false);
    expect(isTransferDelimiter(";")).toBe(false);
    expect(isTransferDelimiter(":")).toBe(false);
    expect(isTransferDelimiter(" ")).toBe(false);
    expect(isTransferDelimiter("x")).toBe(false);
    expect(isTransferDelimiter(null)).toBe(false);
  });
});

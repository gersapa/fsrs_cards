import { useRef, useState, type DragEvent } from "react";

import { HelpButton } from "../../../shell/HelpButton";
import styles from "../TransferPanel.module.css";

export const IMPORT_ACCEPT =
  ".csv,.tsv,.txt,.json,.fsz,.fszd,.fszc,text/csv,text/tab-separated-values,application/json,application/zip,application/x-zip-compressed";

interface FileSectionProps {
  filename: string | null;
  inspecting: boolean;
  inspectError: string | null;
  disabled: boolean;
  onChoose(file: File): void;
}

export function FileSection({
  filename,
  inspecting,
  inspectError,
  disabled,
  onChoose,
}: FileSectionProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  function choose(files: FileList | null) {
    const file = files?.[0];
    if (file) {
      onChoose(file);
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (disabled) {
      return;
    }
    choose(event.dataTransfer.files);
  }

  return (
    <section className={styles.section} data-testid="import-file-section">
      <div className={styles.sectionHeader}>
        <h2>
          File{" "}
          <HelpButton
            topic="transfer"
            hint="Choose a CSV/TSV, archive, or UWorld container. The file's manifest or parsed content decides the format; the extension is only a hint."
            subject="Import file"
          />
        </h2>
        <span className={styles.sectionMeta}>
          {filename ?? "No file chosen"}
        </span>
      </div>
      <div
        className={
          dragActive
            ? `${styles.dropZone} ${styles.dropZoneActive}`
            : styles.dropZone
        }
        data-testid="import-drop-zone"
        onDragEnter={(event) => {
          event.preventDefault();
          if (!disabled) {
            setDragActive(true);
          }
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) {
            setDragActive(false);
          }
        }}
        onDrop={drop}
      >
        <p className={styles.dropZoneTitle}>
          Drop a file here, or choose one.
        </p>
        <p className={styles.hint}>
          CSV/TSV · collection archive (.fsz) · deck archive (.fszd) · UWorld
          container (.fszc). For a split set, choose its part01 parent. You can
          also paste TSV/CSV text with Ctrl+V when no file is selected.
        </p>
        <button
          className={styles.ghost}
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          Choose file…
        </button>
        <input
          ref={input}
          className={styles.hiddenInput}
          type="file"
          accept={IMPORT_ACCEPT}
          data-testid="import-file-input"
          disabled={disabled}
          onChange={(event) => {
            choose(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      {inspecting ? (
        <p className={styles.hint} data-testid="import-inspecting">
          Reading the file…
        </p>
      ) : null}
      {inspectError ? (
        <p className={styles.error} role="alert" data-testid="import-inspect-error">
          {inspectError}
        </p>
      ) : null}
    </section>
  );
}

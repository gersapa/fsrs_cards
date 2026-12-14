import type { DocumentSummaryOut, FsrsCardsClient } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { DialogFrame } from "../../shell/DialogFrame";
import pickerStyles from "../../shell/Picker.module.css";

function displayTitle(title: string): string {
  return title.trim() === "" ? "Untitled" : title;
}

function updatedLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DocumentsPickerDialog({
  client,
  onChoose,
  onClose,
}: {
  client: FsrsCardsClient;
  onChoose: (documentId: string, title: string) => void;
  onClose: () => void;
}) {
  const [documents, setDocuments] = useState<DocumentSummaryOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    client
      .listDocuments()
      .then((result) => {
        if (mounted) {
          setDocuments(result);
        }
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not load documents.",
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  return (
    <DialogFrame
      title="Open document"
      subject="document picker"
      hint="Choose a saved document to open in its own panel."
      helpTopic="documents"
      testId="documents-picker"
      className={pickerStyles.smallWindow}
      onClose={onClose}
    >
      <ul
        className={pickerStyles.list}
        role="listbox"
        aria-label="Documents"
      >
        {error !== null ? (
          <li className={pickerStyles.empty} role="alert">
            {error}
          </li>
        ) : documents === null ? (
          <li className={pickerStyles.empty}>Loading…</li>
        ) : documents.length === 0 ? (
          <li className={pickerStyles.empty}>
            No documents yet. Use New document to create one.
          </li>
        ) : (
          documents.map((document) => (
            <li key={document.document_id}>
              <button
                type="button"
                className={pickerStyles.row}
                role="option"
                aria-selected={false}
                data-testid={`documents-picker-row-${document.document_id}`}
                onClick={() =>
                  onChoose(document.document_id, displayTitle(document.title))
                }
              >
                <span className={pickerStyles.rowLabel}>
                  {displayTitle(document.title)}
                </span>
                <span className={pickerStyles.rowMeta}>
                  {updatedLabel(document.updated_at)}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </DialogFrame>
  );
}

import type { DocumentSummaryOut, FsrsCardsClient } from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { DialogFrame } from "../../shell/DialogFrame";
import pickerStyles from "../../shell/Picker.module.css";
import styles from "./DocumentsPickerDialog.module.css";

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
  const [tagFilter, setTagFilter] = useState("");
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

  const tags = useMemo(() => {
    const names = new Set<string>();
    for (const document of documents ?? []) {
      for (const tag of document.tags) {
        names.add(tag);
      }
    }
    return [...names].sort((left, right) => left.localeCompare(right));
  }, [documents]);

  const visibleDocuments = useMemo(() => {
    if (documents === null) {
      return null;
    }
    if (tagFilter === "") {
      return documents;
    }
    return documents.filter((document) => document.tags.includes(tagFilter));
  }, [documents, tagFilter]);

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
      {tags.length > 0 ? (
        <label className={styles.filter}>
          Tag
          <select
            value={tagFilter}
            aria-label="Filter documents by tag"
            data-testid="documents-picker-tag-filter"
            onChange={(event) => setTagFilter(event.target.value)}
          >
            <option value="">All tags</option>
            {tags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <ul
        className={pickerStyles.list}
        role="listbox"
        aria-label="Documents"
      >
        {error !== null ? (
          <li className={pickerStyles.empty} role="alert">
            {error}
          </li>
        ) : visibleDocuments === null ? (
          <li className={pickerStyles.empty}>Loading…</li>
        ) : visibleDocuments.length === 0 ? (
          <li className={pickerStyles.empty}>
            {documents !== null && documents.length > 0
              ? "No documents have this tag."
              : "No documents yet. Use New document to create one."}
          </li>
        ) : (
          visibleDocuments.map((document) => (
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
                <span className={styles.rowMain}>
                  <span className={pickerStyles.rowLabel}>
                    {displayTitle(document.title)}
                  </span>
                  {document.context.trim() !== "" ? (
                    <span className={styles.rowContext}>
                      {document.context.trim()}
                    </span>
                  ) : null}
                  {document.tags.length > 0 ? (
                    <span className={styles.rowTags}>
                      {document.tags.map((tag) => (
                        <span key={tag} className={styles.tagChip}>
                          {tag}
                        </span>
                      ))}
                    </span>
                  ) : null}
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

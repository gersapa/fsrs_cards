import { FsrsCardsApiError, type DocumentOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { pastedHtmlToMarkdown } from "../../media/pastedHtml";
import { MarkdownFieldEditor } from "../../noteEditor/MarkdownFieldEditor";
import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import { createPlatformAdapter } from "../../platform";
import { ConfirmDialog } from "../../shell/ConfirmDialog";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { isSaveShortcutEvent } from "../../shell/saveShortcut";
import type { PanelProps } from "../../shell/types";
import styles from "./DocumentsPanel.module.css";

export function DocumentsPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const documentId =
    instance.type === "documents" ? instance.config.documentId ?? null : null;
  const panelRef = useRef<HTMLElement | null>(null);

  const [saved, setSaved] = useState<DocumentOut | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(documentId !== null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (documentId === null) {
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    setNotFound(false);
    setError(null);
    client
      .getDocument(documentId)
      .then((document) => {
        if (!mounted) {
          return;
        }
        setSaved(document);
        setTitle(document.title);
        setBody(document.body);
      })
      .catch((caught: unknown) => {
        if (!mounted) {
          return;
        }
        if (caught instanceof FsrsCardsApiError && caught.status === 404) {
          setNotFound(true);
          return;
        }
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load the document.",
        );
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [client, documentId]);

  const dirty =
    saved !== null && (title !== saved.title || body !== saved.body);

  const save = useCallback(async () => {
    if (documentId === null || saved === null || busy) {
      return;
    }
    if (title === saved.title && body === saved.body) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateDocument(documentId, { title, body });
      setSaved(updated);
      setTitle(updated.title);
      setBody(updated.body);
      events.emit("documents.changed", { documentId });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the document.",
      );
    } finally {
      setBusy(false);
    }
  }, [body, busy, client, documentId, events, saved, title]);

  const remove = useCallback(async () => {
    if (documentId === null || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.deleteDocument(documentId);
      setConfirmDelete(false);
      events.emit("documents.changed", { documentId });
      events.emit("pane.closeRequested", { panelId: instance.id });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not delete the document.",
      );
    } finally {
      setBusy(false);
    }
  }, [busy, client, documentId, events, instance.id]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (!isSaveShortcutEvent(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void save();
  }

  function handlePasteHtml(
    target: { start: number; end: number; snapshot: string },
    html: string,
  ): boolean {
    const markdown = pastedHtmlToMarkdown(html);
    if (markdown === null) {
      return false;
    }
    setBody(
      `${target.snapshot.slice(0, target.start)}${markdown}${target.snapshot.slice(target.end)}`,
    );
    return true;
  }

  if (documentId === null) {
    return (
      <section
        className={styles.panel}
        aria-label="Document"
        data-panel-id={instance.id}
        data-testid="documents-panel"
      >
        <p className={styles.state}>No document is selected.</p>
      </section>
    );
  }

  if (loading) {
    return (
      <section
        className={styles.panel}
        aria-label="Document"
        data-panel-id={instance.id}
        data-testid="documents-panel"
      >
        <p className={styles.state}>Loading…</p>
      </section>
    );
  }

  if (notFound) {
    return (
      <section
        className={styles.panel}
        aria-label="Document"
        data-panel-id={instance.id}
        data-testid="documents-panel"
      >
        <p className={styles.state} role="status">
          This document was not found. It may have been deleted.
        </p>
      </section>
    );
  }

  if (saved === null) {
    return (
      <section
        className={styles.panel}
        aria-label="Document"
        data-panel-id={instance.id}
        data-testid="documents-panel"
      >
        <p className={styles.state} role="alert">
          {error ?? "Could not load the document."}
        </p>
      </section>
    );
  }

  return (
    <section
      className={styles.panel}
      ref={panelRef}
      aria-label="Document"
      data-panel-id={instance.id}
      data-testid="documents-panel"
      onKeyDown={handleKeyDown}
    >
      <header className={styles.toolbar}>
        <input
          className={styles.titleInput}
          type="text"
          value={title}
          placeholder="Untitled"
          aria-label="Document title"
          data-testid="document-title"
          onChange={(event) => setTitle(event.target.value)}
        />
        {dirty ? (
          <span className={styles.dirty} data-testid="document-dirty">
            Unsaved changes
          </span>
        ) : null}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            aria-pressed={preview}
            data-testid="document-preview-toggle"
            onClick={() => setPreview((current) => !current)}
          >
            {preview ? "Edit" : "Preview"}
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            data-testid="document-save"
            disabled={!dirty || busy}
            onClick={() => void save()}
          >
            Save
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            data-testid="document-delete"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            Move to Recycle Bin…
          </button>
          <HelpButton
            topic="documents"
            subject="the Documents panel"
            hint="Write Markdown documents, save them, and move them to the Recycle Bin."
          />
        </div>
      </header>
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.body}>
        {preview ? (
          <article
            className={styles.preview}
            data-testid="document-preview"
          >
            <CardMarkdown content={body} />
          </article>
        ) : (
          <div className={styles.bodyEditor} data-testid="document-editor">
            <MarkdownFieldEditor
              fieldName="body"
              value={body}
              previewLinks
              rtl={false}
              fontName={null}
              fontSize={null}
              placeholderText="Write Markdown…"
              focusRequest={null}
              onChange={(value) => setBody(value)}
              onFocus={() => {}}
              onPasteHtml={handlePasteHtml}
              onPasteFiles={() => true}
              onDropFiles={() => true}
              onOpenMediaLink={() => {}}
              onOpenExternalLink={(url) => {
                void createPlatformAdapter().openExternal(url);
              }}
            />
          </div>
        )}
      </div>
      {confirmDelete ? (
        <ConfirmDialog
          confirmation={{
            title: "Move to Recycle Bin?",
            message:
              `Move "${title.trim() || "Untitled"}" to the Recycle Bin? ` +
              "You can restore it later.",
            confirmLabel: "Move to Recycle Bin",
          }}
          busy={busy}
          danger
          testIdPrefix="document-delete"
          container={panelRef.current}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void remove()}
        />
      ) : null}
    </section>
  );
}

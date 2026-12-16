import {
  FsrsCardsApiError,
  type DocumentFolderOut,
  type DocumentOut,
  type TagOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { pastedHtmlToMarkdown } from "../../media/pastedHtml";
import { MarkdownFieldEditor } from "../../noteEditor/MarkdownFieldEditor";
import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import {
  applyInlineFormat,
  type InlineFormat,
  type InlineFormatState,
  type SourceRange,
} from "../../noteTypes/inlineFormat";
import type { CardMarkdownFormatting } from "../../noteTypes/inlineFormatSelection";
import { SelectionFormatToolbar } from "../../noteTypes/SelectionFormatMenu";
import { createPlatformAdapter } from "../../platform";
import { ConfirmDialog } from "../../shell/ConfirmDialog";
import { ContextMenu } from "../../shell/ContextMenu";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { isSaveShortcutEvent } from "../../shell/saveShortcut";
import { documentFolderPath } from "../../shell/documentTree/documentTreeBuilder";
import type { PanelProps } from "../../shell/types";
import {
  appendSuggestedTag,
  filterSuggestedTags,
} from "../../tagSuggestions/tagSuggestions";
import {
  canonicalTagList,
  formatTagList,
  parseTagList,
  sameTagList,
} from "../../tags/tagList";
import { deriveTitleFromBody } from "./documentTitle";
import styles from "./DocumentsPanel.module.css";

function isHttpSource(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

function SummaryPreview({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (expanded) {
      return;
    }
    const node = containerRef.current;
    if (node === null) {
      return;
    }
    const measure = () => {
      setOverflowing(node.scrollHeight > node.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [content, expanded]);

  return (
    <section className={styles.previewSummary}>
      <h2 className={styles.metaLabel}>Summary</h2>
      <div
        ref={containerRef}
        className={
          expanded ? styles.summaryExpanded : styles.summaryCollapsed
        }
        data-testid="document-summary"
      >
        <CardMarkdown content={content} />
      </div>
      {overflowing ? (
        <button
          type="button"
          className={styles.linkButton}
          aria-expanded={expanded}
          data-testid="document-summary-toggle"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      ) : null}
    </section>
  );
}

export function DocumentsPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const documentId =
    instance.type === "documents" ? instance.config.documentId ?? null : null;
  const panelRef = useRef<HTMLElement | null>(null);
  const detailsId = useId();

  const [saved, setSaved] = useState<DocumentOut | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [context, setContext] = useState("");
  const [summary, setSummary] = useState("");
  const [source, setSource] = useState("");
  const [folderId, setFolderId] = useState("");
  const [folders, setFolders] = useState<DocumentFolderOut[]>([]);
  const [tagsText, setTagsText] = useState("");
  const [noteTags, setNoteTags] = useState<TagOut[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [loading, setLoading] = useState(documentId !== null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(
    instance.type === "documents" && instance.config.preview === true,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formatMenu, setFormatMenu] = useState<{
    x: number;
    y: number;
    active: InlineFormatState;
    busy: boolean;
    apply: (format: InlineFormat) => Promise<void>;
  } | null>(null);

  useEffect(() => {
    setFormatMenu(null);
  }, [documentId, preview]);

  useEffect(() => {
    return events.on("documents.previewRequested", ({ documentId: target }) => {
      if (documentId !== null && target === documentId) {
        setPreview(true);
      }
    });
  }, [documentId, events]);

  useEffect(() => {
    let mounted = true;
    client
      .listTags()
      .then((tags) => {
        if (mounted) {
          setNoteTags(tags);
        }
      })
      .catch(() => {
        // Suggestions are optional; the tags field still works without them.
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  useEffect(() => {
    let mounted = true;
    const loadFolders = () => {
      client
        .listDocumentFolders()
        .then((result) => {
          if (mounted) {
            setFolders(result);
          }
        })
        .catch(() => {
          // The folder selector is optional; the document still edits.
        });
    };
    loadFolders();
    const offFolders = events.on("documentFolders.changed", loadFolders);
    return () => {
      mounted = false;
      offFolders();
    };
  }, [client, events]);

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
        setContext(document.context);
        setSummary(document.summary);
        setSource(document.source);
        setFolderId(document.folder_id ?? "");
        setTagsText(formatTagList(document.tags));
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

  const parsedTags = parseTagList(tagsText);
  const dirty =
    saved !== null &&
    (title !== saved.title ||
      body !== saved.body ||
      context !== saved.context ||
      summary !== saved.summary ||
      source !== saved.source ||
      folderId !== (saved.folder_id ?? "") ||
      !sameTagList(parsedTags, saved.tags));

  const visibleTagSuggestions = filterSuggestedTags(noteTags, tagsText);

  const save = useCallback(async () => {
    if (documentId === null || saved === null || busy) {
      return;
    }
    const tags = parseTagList(tagsText);
    if (
      title === saved.title &&
      body === saved.body &&
      context === saved.context &&
      summary === saved.summary &&
      source === saved.source &&
      folderId === (saved.folder_id ?? "") &&
      sameTagList(tags, saved.tags)
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateDocument(documentId, {
        title,
        body,
        context,
        summary,
        source,
        tags,
        folder_id: folderId === "" ? null : folderId,
      });
      setSaved(updated);
      setTitle(updated.title);
      setBody(updated.body);
      setContext(updated.context);
      setSummary(updated.summary);
      setSource(updated.source);
      setFolderId(updated.folder_id ?? "");
      setTagsText(formatTagList(updated.tags));
      events.emit("documents.changed", { documentId });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the document.",
      );
    } finally {
      setBusy(false);
    }
  }, [
    body,
    busy,
    client,
    context,
    documentId,
    events,
    folderId,
    saved,
    source,
    summary,
    tagsText,
    title,
  ]);

  const bodyRef = useRef(body);
  useEffect(() => {
    bodyRef.current = body;
  }, [body]);

  // Inline formatting on the reading preview saves the body immediately
  // through the normal document update; other locally edited fields stay
  // dirty for the regular save button (ADR 0265).
  const applyDocumentFormat = useCallback(
    async (
      range: SourceRange,
      format: InlineFormat,
      active: InlineFormatState,
    ): Promise<void> => {
      if (documentId === null) {
        return;
      }
      const currentBody = bodyRef.current;
      const nextBody = applyInlineFormat(
        currentBody,
        range,
        format,
        active,
      );
      if (nextBody === null) {
        return;
      }
      try {
        const updated = await client.updateDocument(documentId, {
          body: nextBody,
        });
        if (bodyRef.current === currentBody) {
          bodyRef.current = updated.body;
          setBody(updated.body);
        }
        setSaved(updated);
        events.emit("documents.changed", { documentId });
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not save the document.",
        );
      }
    },
    [client, documentId, events],
  );

  const documentFormatting = useMemo<CardMarkdownFormatting>(
    () => ({
      resolve: ({ start, end }) =>
        documentId === null
          ? null
          : {
              apply: (format, active) =>
                applyDocumentFormat({ start, end }, format, active),
            },
      onSelectionContextMenu: (request) => {
        if (request.text.trim() === "") {
          return false;
        }
        setFormatMenu({
          x: request.rect.left,
          y: request.rect.bottom,
          active: request.active,
          busy: false,
          apply: request.apply,
        });
        return true;
      },
    }),
    [applyDocumentFormat, documentId],
  );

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

  function applyBody(nextBody: string) {
    setBody(nextBody);
    setTitle((current) =>
      current.trim() === "" ? deriveTitleFromBody(nextBody) : current,
    );
  }

  function handleBodyPasteHtml(
    target: { start: number; end: number; snapshot: string },
    html: string,
  ): boolean {
    const markdown = pastedHtmlToMarkdown(html);
    if (markdown === null) {
      return false;
    }
    applyBody(
      `${target.snapshot.slice(0, target.start)}${markdown}${target.snapshot.slice(target.end)}`,
    );
    return true;
  }

  function handleSummaryPasteHtml(
    target: { start: number; end: number; snapshot: string },
    html: string,
  ): boolean {
    const markdown = pastedHtmlToMarkdown(html);
    if (markdown === null) {
      return false;
    }
    setSummary(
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

  const previewContext = context.trim();
  const previewSummary = summary.trim();
  const previewSource = source.trim();
  const previewTags = canonicalTagList(parsedTags);
  const hasPreviewMeta =
    previewContext !== "" ||
    previewSource !== "" ||
    previewTags.length > 0 ||
    previewSummary !== "";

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
            hint="Write Markdown documents with context, summary, source, and tags; save them, and move them to the Recycle Bin."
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
            {hasPreviewMeta ? (
              <header
                className={styles.previewMeta}
                data-testid="document-preview-meta"
              >
                {previewContext !== "" ? (
                  <p className={styles.previewContext}>{previewContext}</p>
                ) : null}
                {previewSource !== "" ? (
                  <p className={styles.previewSource}>
                    <span className={styles.metaLabel}>Source</span>
                    {isHttpSource(previewSource) ? (
                      <a
                        className={styles.sourceLink}
                        href={previewSource}
                        rel="noreferrer noopener"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void createPlatformAdapter().openExternal(
                            previewSource,
                          );
                        }}
                      >
                        {previewSource}
                      </a>
                    ) : (
                      <span>{previewSource}</span>
                    )}
                  </p>
                ) : null}
                {previewTags.length > 0 ? (
                  <div
                    className={styles.previewTags}
                    data-testid="document-preview-tags"
                  >
                    {previewTags.map((tag) => (
                      <span key={tag} className={styles.tagChip}>
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
                {previewSummary !== "" ? (
                  <SummaryPreview content={summary} />
                ) : null}
              </header>
            ) : null}
            <CardMarkdown content={body} formatting={documentFormatting} />
          </article>
        ) : (
          <div className={styles.editPane} data-testid="document-editor">
            <section className={styles.details}>
              <button
                type="button"
                className={styles.detailsToggle}
                aria-expanded={detailsOpen}
                aria-controls={detailsId}
                data-testid="document-details-toggle"
                onClick={() => setDetailsOpen((current) => !current)}
              >
                <span aria-hidden="true">{detailsOpen ? "▾" : "▸"}</span>
                Details
              </button>
              {detailsOpen ? (
                <div
                  id={detailsId}
                  className={styles.detailsFields}
                  data-testid="document-details"
                >
                  <label className={styles.field}>
                    Context
                    <input
                      type="text"
                      value={context}
                      placeholder="Why is this document here? (optional)"
                      data-testid="document-context"
                      onChange={(event) => setContext(event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    Source
                    <input
                      type="text"
                      value={source}
                      placeholder="URL, book, or citation (optional)"
                      data-testid="document-source"
                      onChange={(event) => setSource(event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    Folder
                    <select
                      value={folderId}
                      data-testid="document-folder"
                      onChange={(event) => setFolderId(event.target.value)}
                    >
                      <option value="">Unfiled</option>
                      {folders.map((folder) => (
                        <option
                          key={folder.folder_id}
                          value={folder.folder_id}
                        >
                          {documentFolderPath(folders, folder.folder_id) ||
                            folder.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    Tags
                    <input
                      type="text"
                      value={tagsText}
                      placeholder="Comma-separated tags (optional)"
                      data-testid="document-tags"
                      onChange={(event) => setTagsText(event.target.value)}
                    />
                  </label>
                  <div className={styles.summaryField}>
                    <span className={styles.fieldLabel}>Summary</span>
                    <div className={styles.summaryEditor}>
                      <MarkdownFieldEditor
                        fieldName="summary"
                        value={summary}
                        previewLinks
                        rtl={false}
                        fontName={null}
                        fontSize={null}
                        placeholderText="Write a short summary… (optional)"
                        focusRequest={null}
                        onChange={(value) => setSummary(value)}
                        onFocus={() => {}}
                        onPasteHtml={handleSummaryPasteHtml}
                        onPasteFiles={() => true}
                        onDropFiles={() => true}
                        onOpenMediaLink={() => {}}
                        onOpenExternalLink={(url) => {
                          void createPlatformAdapter().openExternal(url);
                        }}
                      />
                    </div>
                  </div>
                  {visibleTagSuggestions.length > 0 ? (
                    <div
                      className={styles.tagSuggestions}
                      role="group"
                      aria-label="Suggested tags from notes"
                      data-testid="document-tag-suggestions"
                    >
                      <span
                        className={styles.tagSuggestionsLabel}
                        aria-hidden="true"
                      >
                        Suggested
                      </span>
                      {visibleTagSuggestions.map((tag) => (
                        <button
                          key={tag.name}
                          type="button"
                          className={styles.tagSuggestionChip}
                          aria-label={`Add tag ${tag.name} to document`}
                          data-testid="document-tag-suggestion"
                          onClick={() =>
                            setTagsText((current) =>
                              appendSuggestedTag(current, tag.name),
                            )
                          }
                        >
                          {tag.name}
                          <span aria-hidden="true">+</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
            <div className={styles.bodyEditor}>
              <MarkdownFieldEditor
                fieldName="body"
                value={body}
                previewLinks
                rtl={false}
                fontName={null}
                fontSize={null}
                placeholderText="Write Markdown…"
                focusRequest={null}
                onChange={(value) => applyBody(value)}
                onFocus={() => {}}
                onPasteHtml={handleBodyPasteHtml}
                onPasteFiles={() => true}
                onDropFiles={() => true}
                onOpenMediaLink={() => {}}
                onOpenExternalLink={(url) => {
                  void createPlatformAdapter().openExternal(url);
                }}
              />
            </div>
          </div>
        )}
      </div>
      {formatMenu !== null ? (
        <ContextMenu
          x={formatMenu.x}
          y={formatMenu.y}
          label="Selection"
          container={panelRef.current}
          testId="document-selection-menu"
          header={
            <SelectionFormatToolbar
              testId="selection-format-controls"
              active={formatMenu.active}
              busy={formatMenu.busy}
              onFormat={(format) => {
                if (formatMenu.busy) {
                  return;
                }
                setFormatMenu((current) =>
                  current !== null && !current.busy
                    ? { ...current, busy: true }
                    : current,
                );
                void formatMenu.apply(format).finally(() => {
                  setFormatMenu((latest) =>
                    latest !== null && latest.busy === true ? null : latest,
                  );
                });
              }}
              onDismiss={() => setFormatMenu(null)}
            />
          }
          onClose={() => setFormatMenu(null)}
          items={[]}
        />
      ) : null}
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

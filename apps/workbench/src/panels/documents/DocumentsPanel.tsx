import {
  FsrsCardsApiError,
  type DocumentFolderOut,
  type DocumentOut,
  type MediaListItemOut,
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
import type {
  ChangeEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";

import { useMediaContext } from "../../media/MediaContext";
import { MediaLinkViewer } from "../../media/MediaLinkViewer";
import {
  MEDIA_ACCEPT,
  joinMediaMarkdown,
  mediaAltFromName,
  mediaLinkMarkdown,
  mediaMarkdown,
  mediaRejectionHint,
  pickMediaFiles,
  trimSelectionWhitespace,
} from "../../media/editorMedia";
import { extractPastedDiagrams } from "../../media/pastedDiagram";
import { pastedHtmlToMarkdown } from "../../media/pastedHtml";
import { normalizePastedDollarMath } from "../../media/pastedMath";
import {
  MarkdownFieldEditor,
  type FieldEditorHandle,
} from "../../noteEditor/MarkdownFieldEditor";
import { MediaPickerDialog } from "../../noteEditor/MediaPickerDialog";
import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import { normalizeExternalUrl } from "../../noteTypes/cardMarkdownPolicy";
import {
  applyInlineFormat,
  deleteInlineRange,
  insertInlineText,
  isInlineInsertOffset,
  replaceInlineSelection,
  type InlineFormat,
  type InlineFormatState,
  type SourceRange,
} from "../../noteTypes/inlineFormat";
import {
  caretOffsetAfterDelete,
  InlineEditHistory,
  type InlineEditKind,
} from "../../noteTypes/inlineEditHistory";
import type {
  CardMarkdownCaretRequest,
  CardMarkdownCaretTarget,
  CardMarkdownFormatting,
  CaretHistoryRestore,
} from "../../noteTypes/inlineFormatSelection";
import { CaretSymbolMenu } from "../../noteTypes/CaretSymbolMenu";
import { SelectionFormatToolbar } from "../../noteTypes/SelectionFormatMenu";
import { createPlatformAdapter } from "../../platform";
import { ConfirmDialog } from "../../shell/ConfirmDialog";
import { ContextMenu } from "../../shell/ContextMenu";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { ownerDocumentOf, ownerWindowOf } from "../../shell/portalTarget";
import {
  isCloseShortcutEvent,
  isSaveShortcutEvent,
} from "../../shell/saveShortcut";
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
import { CommentsWindow } from "./CommentsWindow";
import { DocumentEditorToolbar } from "./DocumentEditorToolbar";
import {
  indentLinesEdit,
  isDocumentEditShortcut,
  prefixLinesEdit,
  wrapLinesBlockEdit,
  wrapSelectionEdit,
  type DocumentMarkdownField,
  type DocumentTextEdit,
} from "./documentEditing";
import { deriveTitleFromBody } from "./documentTitle";
import styles from "./DocumentsPanel.module.css";

interface DocumentInsertTarget {
  field: DocumentMarkdownField;
  start: number;
  end: number;
  snapshot: string;
}

interface UndoRedoState {
  canUndo: boolean;
  canRedo: boolean;
}

const NO_HISTORY: UndoRedoState = { canUndo: false, canRedo: false };
const COMMENTS_AUTOSAVE_DELAY_MS = 500;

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

export function DocumentsPanel({ instance, active = false }: PanelProps) {
  const { client, events } = useServices();
  const media = useMediaContext();
  const documentId =
    instance.type === "documents" ? instance.config.documentId ?? null : null;
  const documentIdRef = useRef(documentId);
  documentIdRef.current = documentId;
  const panelRef = useRef<HTMLElement | null>(null);
  const bodyHandleRef = useRef<FieldEditorHandle | null>(null);
  const summaryHandleRef = useRef<FieldEditorHandle | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const mediaTargetRef = useRef<DocumentInsertTarget | null>(null);
  const focusTokenRef = useRef(0);
  const detailsId = useId();

  const [saved, setSaved] = useState<DocumentOut | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [context, setContext] = useState("");
  const [summary, setSummary] = useState("");
  const [comments, setComments] = useState("");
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
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [previewMenu, setPreviewMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [formatMenu, setFormatMenu] = useState<{
    x: number;
    y: number;
    active: InlineFormatState;
    busy: boolean;
    apply: (format: InlineFormat) => Promise<void>;
    replace: (text: string) => Promise<void>;
  } | null>(null);
  const [caretMenu, setCaretMenu] = useState<{
    x: number;
    y: number;
    busy: boolean;
    target: CardMarkdownCaretTarget;
  } | null>(null);
  const [focusedField, setFocusedField] =
    useState<DocumentMarkdownField | null>(null);
  const [focusRequest, setFocusRequest] = useState<{
    field: DocumentMarkdownField;
    token: number;
    start: number;
    end: number;
  } | null>(null);
  const [historyStates, setHistoryStates] = useState<
    Record<DocumentMarkdownField, UndoRedoState>
  >({ body: NO_HISTORY, summary: NO_HISTORY });
  const [sourceFields, setSourceFields] = useState<
    Record<DocumentMarkdownField, boolean>
  >({ body: false, summary: false });
  const [uploadingMedia, setUploadingMedia] = useState(0);
  const [mediaMenu, setMediaMenu] = useState<{
    x: number;
    y: number;
    target: DocumentInsertTarget;
  } | null>(null);
  const [mediaInsertTarget, setMediaInsertTarget] =
    useState<DocumentInsertTarget | null>(null);
  const [mediaLinkTarget, setMediaLinkTarget] = useState<
    (DocumentInsertTarget & { text: string }) | null
  >(null);
  const [mediaLinkViewer, setMediaLinkViewer] = useState<{
    mediaId: string;
    label: string;
  } | null>(null);

  const confirmedCommentsRef = useRef<string | null>(null);
  const pendingCommentsRef = useRef<string | null>(null);
  const commentsTimerRef = useRef<number | null>(null);
  const commentsSavingRef = useRef(false);
  const commentsSavePromiseRef = useRef<Promise<void>>(Promise.resolve());

  const flushComments = useCallback(async (): Promise<void> => {
    if (commentsSavingRef.current) {
      await commentsSavePromiseRef.current;
    }
    if (commentsSavingRef.current) {
      return;
    }
    const targetDocumentId = documentIdRef.current;
    if (targetDocumentId === null || pendingCommentsRef.current === null) {
      return;
    }
    commentsSavingRef.current = true;
    const run = (async () => {
      try {
        while (pendingCommentsRef.current !== null) {
          const target = pendingCommentsRef.current;
          pendingCommentsRef.current = null;
          try {
            const updated = await client.updateDocument(targetDocumentId, {
              comments: target,
            });
            confirmedCommentsRef.current = updated.comments;
            setSaved((current) =>
              current !== null &&
              current.document_id === updated.document_id
                ? {
                    ...current,
                    comments: updated.comments,
                    updated_at: updated.updated_at,
                  }
                : updated,
            );
            events.emit("documents.changed", {
              documentId: targetDocumentId,
            });
          } catch (caught) {
            pendingCommentsRef.current = target;
            setError(
              caught instanceof Error
                ? caught.message
                : "Could not save comments.",
            );
            break;
          }
        }
      } finally {
        commentsSavingRef.current = false;
      }
    })();
    commentsSavePromiseRef.current = run;
    await run;
  }, [client, events]);

  const changeComments = useCallback(
    (value: string) => {
      setComments(value);
      setError(null);
      if (commentsTimerRef.current !== null) {
        window.clearTimeout(commentsTimerRef.current);
        commentsTimerRef.current = null;
      }
      if (documentIdRef.current === null) {
        return;
      }
      if (
        value === confirmedCommentsRef.current &&
        !commentsSavingRef.current
      ) {
        pendingCommentsRef.current = null;
        return;
      }
      pendingCommentsRef.current = value;
      commentsTimerRef.current = window.setTimeout(() => {
        commentsTimerRef.current = null;
        void flushComments();
      }, COMMENTS_AUTOSAVE_DELAY_MS);
    },
    [flushComments],
  );

  const openComments = useCallback(() => {
    setFormatMenu(null);
    setCaretMenu(null);
    setPreviewMenu(null);
    setCommentsOpen(true);
  }, []);

  const closeCommentsWindow = useCallback(() => {
    setCommentsOpen(false);
    if (commentsTimerRef.current !== null) {
      window.clearTimeout(commentsTimerRef.current);
      commentsTimerRef.current = null;
    }
    void flushComments();
  }, [flushComments]);

  const handlePreviewContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      setFormatMenu(null);
      setCaretMenu(null);
      setPreviewMenu({ x: event.clientX, y: event.clientY });
    },
    [],
  );

  useEffect(() => {
    setFormatMenu(null);
    setHistoryStates({ body: NO_HISTORY, summary: NO_HISTORY });
    setMediaMenu(null);
    setMediaInsertTarget(null);
    setMediaLinkTarget(null);
    setMediaLinkViewer(null);
    setPreviewMenu(null);
    setCommentsOpen(false);
  }, [documentId, preview]);

  useEffect(() => {
    if (preview) {
      return;
    }
    setCommentsOpen(false);
    if (commentsTimerRef.current !== null) {
      window.clearTimeout(commentsTimerRef.current);
      commentsTimerRef.current = null;
    }
    void flushComments();
  }, [flushComments, preview]);

  useEffect(() => {
    if (documentId === null) {
      return;
    }
    return () => {
      if (commentsTimerRef.current !== null) {
        window.clearTimeout(commentsTimerRef.current);
        commentsTimerRef.current = null;
      }
      const pending = pendingCommentsRef.current;
      pendingCommentsRef.current = null;
      if (pending !== null) {
        void client
          .updateDocument(documentId, { comments: pending })
          .catch(() => {
            // The panel is gone; best-effort flush on unmount or doc switch.
          });
      }
    };
  }, [client, documentId]);

  useEffect(() => {
    setFocusRequest(null);
  }, [documentId]);

  useEffect(() => {
    if (preview) {
      setFocusedField(null);
      setFocusRequest(null);
    }
  }, [preview]);

  useEffect(() => {
    setFocusedField(null);
  }, [documentId]);

  // Plain E in the active preview pane opens edit mode, including when focus
  // still sits on the sidebar row that opened the document.
  useEffect(() => {
    if (!preview || saved === null) {
      return;
    }
    let win = ownerWindowOf(panelRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      const panel = panelRef.current;
      const panelIsActive =
        active ||
        (panel !== null &&
          (panel.contains(win.document.activeElement) ||
            panel.closest(".dv-groupview.dv-active-group") !== null));
      if (!panelIsActive) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const editableTarget =
        target !== null &&
        target.closest(
          'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]',
        ) !== null;
      const overlayOpen =
        win.document.querySelector(
          '[role="dialog"], [aria-modal="true"], [data-context-menu]',
        ) !== null;
      if (
        !isDocumentEditShortcut({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          defaultPrevented: event.defaultPrevented,
          editableTarget,
          overlayOpen,
        })
      ) {
        return;
      }
      event.preventDefault();
      focusTokenRef.current += 1;
      setFocusRequest({
        field: "body",
        token: focusTokenRef.current,
        start: body.length,
        end: body.length,
      });
      setPreview(false);
    };
    const install = () => {
      win = ownerWindowOf(panelRef.current);
      win.addEventListener("keydown", onKeyDown);
    };
    install();
    const offMoved = events.on("pane.moved", ({ panelId }) => {
      if (panelId !== instance.id) {
        return;
      }
      win.removeEventListener("keydown", onKeyDown);
      install();
    });
    return () => {
      offMoved();
      win.removeEventListener("keydown", onKeyDown);
    };
  }, [active, body.length, events, instance.id, preview, saved]);

  // In edit mode, Ctrl/Cmd+W or Escape returns to the rendered Preview and
  // keeps draft edits. Overlay dialogs and menus keep the key so they close
  // themselves first.
  useEffect(() => {
    if (preview || saved === null) {
      return;
    }
    let doc = ownerDocumentOf(panelRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) {
        return;
      }
      const escape =
        event.key === "Escape" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey;
      if (!escape && !isCloseShortcutEvent(event)) {
        return;
      }
      const root = panelRef.current;
      if (root === null) {
        return;
      }
      const target = event.target instanceof Node ? event.target : null;
      const activeElement = doc.activeElement;
      const focusInsideEditor =
        (target !== null && root.contains(target)) ||
        (activeElement !== null && root.contains(activeElement));
      if (!focusInsideEditor) {
        return;
      }
      if (
        doc.querySelector(
          '[role="dialog"], [aria-modal="true"], [data-floating-window], [data-context-menu]',
        ) !== null
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setPreview(true);
    };
    const install = () => {
      doc = ownerDocumentOf(panelRef.current);
      doc.addEventListener("keydown", onKeyDown, true);
    };
    install();
    const offMoved = events.on("pane.moved", ({ panelId }) => {
      if (panelId !== instance.id) {
        return;
      }
      doc.removeEventListener("keydown", onKeyDown, true);
      install();
    });
    return () => {
      offMoved();
      doc.removeEventListener("keydown", onKeyDown, true);
    };
  }, [events, instance.id, preview, saved]);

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
        confirmedBodyRef.current = document.body;
        setTitle(document.title);
        setBody(document.body);
        setContext(document.context);
        setSummary(document.summary);
        setComments(document.comments);
        confirmedCommentsRef.current = document.comments;
        pendingCommentsRef.current = null;
        if (commentsTimerRef.current !== null) {
          window.clearTimeout(commentsTimerRef.current);
          commentsTimerRef.current = null;
        }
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
      comments !== saved.comments ||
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
      comments === saved.comments &&
      source === saved.source &&
      folderId === (saved.folder_id ?? "") &&
      sameTagList(tags, saved.tags) &&
      commentsTimerRef.current === null &&
      pendingCommentsRef.current === null
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    if (commentsTimerRef.current !== null) {
      window.clearTimeout(commentsTimerRef.current);
      commentsTimerRef.current = null;
    }
    try {
      await flushComments();
      const updated = await client.updateDocument(documentId, {
        title,
        body,
        context,
        summary,
        comments,
        source,
        tags,
        folder_id: folderId === "" ? null : folderId,
      });
      setSaved(updated);
      confirmedBodyRef.current = updated.body;
      confirmedCommentsRef.current = updated.comments;
      pendingCommentsRef.current = null;
      setTitle(updated.title);
      setBody(updated.body);
      setContext(updated.context);
      setSummary(updated.summary);
      setComments(updated.comments);
      setSource(updated.source);
      setFolderId(updated.folder_id ?? "");
      setTagsText(formatTagList(updated.tags));
      setError(null);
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
    comments,
    context,
    documentId,
    events,
    flushComments,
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
  const summaryRef = useRef(summary);
  useEffect(() => {
    summaryRef.current = summary;
  }, [summary]);
  const historyRef = useRef(new InlineEditHistory());
  const pendingBodySaveRef = useRef<string | null>(null);
  const savingBodyRef = useRef(false);
  const confirmedBodyRef = useRef<string | null>(null);
  const bodySavePromiseRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    historyRef.current.clear();
    pendingBodySaveRef.current = null;
    confirmedBodyRef.current = saved?.body ?? null;
  }, [documentId]);

  const flushDocumentBody = useCallback(async (): Promise<void> => {
    if (documentId === null || savingBodyRef.current) {
      return;
    }
    savingBodyRef.current = true;
    try {
      while (pendingBodySaveRef.current !== null) {
        const target = pendingBodySaveRef.current;
        pendingBodySaveRef.current = null;
        try {
          const updated = await client.updateDocument(documentId, {
            body: target,
          });
          confirmedBodyRef.current = updated.body;
          if (pendingBodySaveRef.current === null) {
            if (bodyRef.current === target) {
              bodyRef.current = updated.body;
              setBody(updated.body);
            }
            setSaved(updated);
          }
          events.emit("documents.changed", { documentId });
        } catch (caught) {
          pendingBodySaveRef.current = null;
          const rollback = confirmedBodyRef.current;
          if (rollback !== null) {
            bodyRef.current = rollback;
            setBody(rollback);
          }
          historyRef.current.clear();
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not save the document.",
          );
          break;
        }
      }
    } finally {
      savingBodyRef.current = false;
    }
  }, [client, documentId, events]);

  const mutateDocumentBody = useCallback(
    (
      kind: InlineEditKind,
      current: string,
      next: string,
      carets?: { before?: number; after?: number },
    ): boolean => {
      if (documentId === null || next === current) {
        return false;
      }
      historyRef.current.push({
        kind,
        before: current,
        after: next,
        renderedBefore: current,
        renderedAfter: next,
        caretBefore: carets?.before,
        caretAfter: carets?.after,
      });
      bodyRef.current = next;
      setBody(next);
      pendingBodySaveRef.current = next;
      const save = flushDocumentBody();
      bodySavePromiseRef.current = save;
      return true;
    },
    [documentId, flushDocumentBody],
  );

  const undoDocumentEdit = useCallback(
    (redo: boolean, content: string): CaretHistoryRestore | null => {
      const entry = redo ? historyRef.current.redo() : historyRef.current.undo();
      if (entry === null) {
        return null;
      }
      const nextValue = redo ? entry.after : entry.before;
      const current = bodyRef.current;
      bodyRef.current = nextValue;
      setBody(nextValue);
      pendingBodySaveRef.current = nextValue;
      void flushDocumentBody();
      const rendered = redo ? entry.renderedAfter : entry.renderedBefore;
      const offset = redo ? entry.caretAfter : entry.caretBefore;
      return {
        content:
          rendered !== undefined && entry.renderedAfter === content
            ? rendered
            : null,
        offset: offset ?? null,
      };
    },
    [flushDocumentBody],
  );

  // Inline formatting on the reading preview saves the body immediately
  // through the normal document update; other locally edited fields stay
  // dirty for the regular save button (ADR 0265, ADR 0274).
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
      mutateDocumentBody("format", currentBody, nextBody);
      await bodySavePromiseRef.current;
    },
    [documentId, mutateDocumentBody],
  );

  const applyDocumentReplace = useCallback(
    async (range: SourceRange, text: string): Promise<void> => {
      if (documentId === null) {
        return;
      }
      const currentBody = bodyRef.current;
      const nextBody = replaceInlineSelection(currentBody, range, text);
      if (nextBody === null) {
        return;
      }
      mutateDocumentBody("replace", currentBody, nextBody);
      await bodySavePromiseRef.current;
    },
    [documentId, mutateDocumentBody],
  );

  const applyDocumentInsert = useCallback(
    (
      offset: number,
      text: string,
      kind: InlineEditKind = "insert",
    ): boolean => {
      if (documentId === null) {
        return false;
      }
      const currentBody = bodyRef.current;
      const nextBody = insertInlineText(currentBody, offset, text);
      if (nextBody === null) {
        return false;
      }
      return mutateDocumentBody(kind, currentBody, nextBody, {
        before: offset,
        after: offset + text.length,
      });
    },
    [documentId, mutateDocumentBody],
  );

  const applyDocumentDelete = useCallback(
    (
      range: SourceRange,
      kind: InlineEditKind = "backspace",
      caretOffset?: number,
    ): boolean => {
      if (documentId === null) {
        return false;
      }
      const currentBody = bodyRef.current;
      const nextBody = deleteInlineRange(currentBody, range);
      if (nextBody === null) {
        return false;
      }
      return mutateDocumentBody(kind, currentBody, nextBody, {
        before: caretOffset,
        after:
          caretOffset === undefined
            ? undefined
            : caretOffsetAfterDelete(caretOffset, range.start, range.end),
      });
    },
    [documentId, mutateDocumentBody],
  );

  const openCaretMenu = useCallback(
    (request: CardMarkdownCaretRequest): boolean => {
      setFormatMenu(null);
      setCaretMenu({
        x: request.x,
        y: request.y,
        busy: false,
        target: request.target,
      });
      return true;
    },
    [],
  );

  const documentFormatting = useMemo<CardMarkdownFormatting>(
    () => ({
      resolve: ({ start, end }) =>
        documentId === null
          ? null
          : {
              apply: (format, active) =>
                applyDocumentFormat({ start, end }, format, active),
              replace: (text) =>
                applyDocumentReplace({ start, end }, text),
            },
      resolveCaret: ({ content, offset }) =>
        documentId === null || !isInlineInsertOffset(content, offset)
          ? null
          : {
              insert: (text) => applyDocumentInsert(offset, text, "insert"),
              type: (text) => applyDocumentInsert(offset, text, "type"),
              delete: (range, direction = "backspace") =>
                applyDocumentDelete(range, direction, offset),
              deleteWord: (range) =>
                applyDocumentDelete(range, "word", offset),
              undo: () => undoDocumentEdit(false, content),
              redo: () => undoDocumentEdit(true, content),
            },
      onSelectionContextMenu: (request) => {
        if (request.text.trim() === "") {
          return false;
        }
        setCaretMenu(null);
        setFormatMenu({
          x: request.rect.left,
          y: request.rect.bottom,
          active: request.active,
          busy: false,
          apply: request.apply,
          replace: request.replace,
        });
        return true;
      },
      onCaretRequest: openCaretMenu,
    }),
    [
      applyDocumentDelete,
      applyDocumentFormat,
      applyDocumentInsert,
      applyDocumentReplace,
      documentId,
      openCaretMenu,
      undoDocumentEdit,
    ],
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

  function fieldHandle(field: DocumentMarkdownField): FieldEditorHandle | null {
    return field === "body" ? bodyHandleRef.current : summaryHandleRef.current;
  }

  function fieldValue(field: DocumentMarkdownField): string {
    const handle = fieldHandle(field);
    if (handle !== null) {
      return handle.getValue();
    }
    return field === "body" ? bodyRef.current : summaryRef.current;
  }

  function setFieldValue(field: DocumentMarkdownField, value: string) {
    if (field === "body") {
      applyBody(value);
    } else {
      setSummary(value);
    }
  }

  function captureTarget(field: DocumentMarkdownField): DocumentInsertTarget {
    const value = fieldValue(field);
    const handle = fieldHandle(field);
    return {
      field,
      snapshot: value,
      start: handle?.selectionStart ?? value.length,
      end: handle?.selectionEnd ?? value.length,
    };
  }

  function insertAtTarget(
    target: DocumentInsertTarget,
    text: string,
    userEvent = "input",
  ) {
    const handle = fieldHandle(target.field);
    const current = fieldValue(target.field);
    const bounds = trimSelectionWhitespace(
      target.snapshot,
      target.start,
      target.end,
    );
    let from = bounds.start;
    let to = bounds.end;
    let insert = text;
    if (current !== target.snapshot) {
      // The field changed while an upload was in flight; append instead of
      // overwriting the newer text.
      const separator = current && !current.endsWith("\n") ? "\n\n" : "";
      from = current.length;
      to = current.length;
      insert = `${separator}${text}`;
    }
    const caret = from + insert.length;
    if (handle !== null) {
      handle.replaceRange(from, to, insert, { anchor: caret }, userEvent);
      handle.focus();
      return;
    }
    setFieldValue(
      target.field,
      `${current.slice(0, from)}${insert}${current.slice(to)}`,
    );
  }

  function focusedSelection(): {
    value: string;
    start: number;
    end: number;
  } | null {
    const field = focusedField;
    if (field === null) {
      return null;
    }
    const handle = fieldHandle(field);
    if (handle === null) {
      return null;
    }
    return {
      value: handle.getValue(),
      start: handle.selectionStart,
      end: handle.selectionEnd,
    };
  }

  function applyEditToFocused(edit: DocumentTextEdit) {
    const field = focusedField;
    if (field === null) {
      return;
    }
    const handle = fieldHandle(field);
    if (handle === null) {
      const value = fieldValue(field);
      setFieldValue(
        field,
        `${value.slice(0, edit.from)}${edit.insert}${value.slice(edit.to)}`,
      );
      return;
    }
    handle.replaceRange(edit.from, edit.to, edit.insert, {
      anchor: edit.selectionStart,
      head: edit.selectionEnd,
    });
    handle.focus();
  }

  function wrapFocused(prefix: string, suffix: string, placeholder: string) {
    const selection = focusedSelection();
    if (selection === null) {
      return;
    }
    applyEditToFocused(
      wrapSelectionEdit(
        selection.value,
        selection.start,
        selection.end,
        prefix,
        suffix,
        placeholder,
      ),
    );
  }

  function wrapLinesFocused(className: string) {
    const field = focusedField;
    if (field === null) {
      return;
    }
    const selection = focusedSelection();
    if (selection === null) {
      return;
    }
    applyEditToFocused(
      wrapLinesBlockEdit(
        selection.value,
        selection.start,
        selection.end,
        `<div class="${className}">`,
        "</div>",
      ),
    );
  }

  function prefixLinesFocused(makePrefix: (index: number) => string) {
    const selection = focusedSelection();
    if (selection === null) {
      return;
    }
    applyEditToFocused(
      prefixLinesEdit(
        selection.value,
        selection.start,
        selection.end,
        makePrefix,
      ),
    );
  }

  function indentLinesFocused(spaces: number) {
    const selection = focusedSelection();
    if (selection === null) {
      return;
    }
    applyEditToFocused(
      indentLinesEdit(
        selection.value,
        selection.start,
        selection.end,
        spaces,
      ),
    );
  }

  function insertIntoFocused(text: string) {
    const field = focusedField;
    if (field === null) {
      return;
    }
    insertAtTarget(captureTarget(field), text);
  }

  function insertLink() {
    const answer = window.prompt(
      "Link URL (https://, http://, or mailto:)",
      "https://",
    );
    if (answer === null) {
      return;
    }
    const url = normalizeExternalUrl(answer, "link");
    if (!url) {
      events.emit("status.hint", {
        text: "Enter an http://, https://, or mailto: link.",
      });
      return;
    }
    wrapFocused("[", `](${url})`, "text");
  }

  function insertImageUrl() {
    const answer = window.prompt("Image URL (https://)", "https://");
    if (answer === null) {
      return;
    }
    const url = normalizeExternalUrl(answer, "image");
    if (!url) {
      events.emit("status.hint", {
        text: "Enter an https:// image URL.",
      });
      return;
    }
    wrapFocused("![", `](${url})`, "alt");
  }

  function insertMediaFromFiles(
    target: DocumentInsertTarget,
    files: readonly File[],
  ): boolean {
    if (files.length === 0) {
      return false;
    }
    const { accepted, rejected } = pickMediaFiles(files);
    const hint = mediaRejectionHint(rejected);
    if (hint !== null) {
      events.emit("status.hint", { text: hint });
    }
    if (accepted.length > 0) {
      void uploadMediaFiles(target, accepted);
    }
    return true;
  }

  async function uploadMediaFiles(
    target: DocumentInsertTarget,
    files: readonly File[],
  ) {
    const targetDocumentId = documentIdRef.current;
    setUploadingMedia((count) => count + files.length);
    try {
      type Uploaded = { alt: string; mediaId: string };
      const results: PromiseSettledResult<Uploaded>[] = new Array(
        files.length,
      );
      let next = 0;
      // Two in flight at most: a 250 MB video and its browser blob are heavy.
      const worker = async () => {
        while (next < files.length) {
          const index = next;
          next += 1;
          const file = files[index];
          if (file === undefined) {
            return;
          }
          try {
            const uploaded = await client.uploadMedia(file);
            media?.putLocal(uploaded.media_id, file, uploaded.mime_type);
            results[index] = {
              status: "fulfilled",
              value: {
                alt: mediaAltFromName(file.name),
                mediaId: uploaded.media_id,
              },
            };
          } catch (error) {
            results[index] = { status: "rejected", reason: error };
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(2, files.length) }, worker),
      );
      const successes: { alt: string; mediaId: string }[] = [];
      let failures = 0;
      let firstFailure: unknown = null;
      for (const result of results) {
        if (result.status === "fulfilled") {
          successes.push(result.value);
        } else {
          failures += 1;
          if (firstFailure === null) {
            firstFailure = result.reason;
          }
        }
      }
      if (successes.length > 0) {
        if (documentIdRef.current === targetDocumentId) {
          insertAtTarget(target, joinMediaMarkdown(successes), "input.paste");
        }
        events.emit("media.changed", {
          mediaIds: successes.map((entry) => entry.mediaId),
          deleted: false,
        });
      }
      if (failures > 0) {
        events.emit("status.hint", {
          text:
            failures === 1 && firstFailure instanceof Error
              ? firstFailure.message
              : failures === 1
                ? "One media upload failed."
                : `${failures} media uploads failed.`,
        });
      }
    } finally {
      setUploadingMedia((count) => Math.max(0, count - files.length));
    }
  }

  function handlePasteHtml(
    field: DocumentMarkdownField,
    target: { start: number; end: number; snapshot: string },
    html: string,
  ): boolean {
    const result = extractPastedDiagrams(html);
    if (result.status === "none") {
      const markdown = pastedHtmlToMarkdown(html);
      if (markdown === null) {
        return false;
      }
      insertAtTarget(
        { field, ...target },
        normalizePastedDollarMath(markdown),
        "input.paste",
      );
      return true;
    }
    if (result.files.length > 0) {
      insertMediaFromFiles({ field, ...target }, result.files);
    } else {
      events.emit("status.hint", {
        text:
          "That diagram could not be captured. Copy it as an image or save " +
          "it and paste the file.",
      });
    }
    return true;
  }

  function handlePasteText(
    field: DocumentMarkdownField,
    target: { start: number; end: number; snapshot: string },
    text: string,
  ): boolean {
    const normalized = normalizePastedDollarMath(text);
    if (normalized === text) {
      return false;
    }
    insertAtTarget({ field, ...target }, normalized, "input.paste");
    return true;
  }

  function handleMediaFilesPicked(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    const target = mediaTargetRef.current;
    mediaTargetRef.current = null;
    if (target === null || files.length === 0) {
      return;
    }
    insertMediaFromFiles(target, files);
  }

  function openMediaMenu(event: ReactMouseEvent<HTMLButtonElement>) {
    if (focusedField === null) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setMediaMenu({
      x: rect.left,
      y: rect.bottom + 4,
      target: captureTarget(focusedField),
    });
  }

  function chooseMediaFromLibrary() {
    const pending = mediaMenu;
    setMediaMenu(null);
    if (pending !== null) {
      setMediaInsertTarget(pending.target);
    }
  }

  function chooseMediaUpload() {
    const pending = mediaMenu;
    setMediaMenu(null);
    if (pending === null) {
      return;
    }
    mediaTargetRef.current = pending.target;
    mediaInputRef.current?.click();
  }

  function insertPickedMedia(item: MediaListItemOut) {
    const pending = mediaInsertTarget;
    if (pending === null) {
      return;
    }
    setMediaInsertTarget(null);
    insertAtTarget(
      pending,
      mediaMarkdown(mediaAltFromName(item.original_name), item.media_id),
    );
  }

  function closeMediaInsertPicker() {
    const pending = mediaInsertTarget;
    setMediaInsertTarget(null);
    if (pending !== null) {
      const handle = fieldHandle(pending.field);
      handle?.setSelection(pending.start, pending.end);
      handle?.focus();
    }
  }

  function openMediaLinkPicker() {
    const field = focusedField;
    if (field === null) {
      return;
    }
    const handle = fieldHandle(field);
    if (handle === null) {
      return;
    }
    const value = handle.getValue();
    const { start, end } = trimSelectionWhitespace(
      value,
      handle.selectionStart,
      handle.selectionEnd,
    );
    const selected = value.slice(start, end);
    if (!selected) {
      events.emit("status.hint", {
        text: "Select the text to link, then choose an image.",
      });
      handle.focus();
      return;
    }
    setMediaLinkTarget({
      field,
      start,
      end,
      snapshot: value,
      text: selected,
    });
  }

  function linkMedia(item: MediaListItemOut) {
    const pending = mediaLinkTarget;
    if (pending === null) {
      return;
    }
    setMediaLinkTarget(null);
    insertAtTarget(
      pending,
      mediaLinkMarkdown(pending.text, item.media_id),
    );
  }

  function closeMediaLinkPicker() {
    const pending = mediaLinkTarget;
    setMediaLinkTarget(null);
    if (pending !== null) {
      const handle = fieldHandle(pending.field);
      handle?.setSelection(pending.start, pending.end);
      handle?.focus();
    }
  }

  function updateHistory(
    field: DocumentMarkdownField,
    state: UndoRedoState,
  ) {
    setHistoryStates((current) => {
      const previous = current[field];
      if (
        previous.canUndo === state.canUndo &&
        previous.canRedo === state.canRedo
      ) {
        return current;
      }
      return { ...current, [field]: state };
    });
  }

  function undoFocused() {
    const field = focusedField;
    if (field === null || busy) {
      return;
    }
    const handle = fieldHandle(field);
    if (handle === null) {
      return;
    }
    handle.undo();
    handle.focus();
  }

  function redoFocused() {
    const field = focusedField;
    if (field === null || busy) {
      return;
    }
    const handle = fieldHandle(field);
    if (handle === null) {
      return;
    }
    handle.redo();
    handle.focus();
  }

  function toggleSourceForFocused() {
    const field = focusedField;
    if (field === null) {
      return;
    }
    setSourceFields((current) => ({
      ...current,
      [field]: !current[field],
    }));
    fieldHandle(field)?.focus();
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
  const focusedHistory =
    focusedField !== null ? historyStates[focusedField] : NO_HISTORY;
  const focusedLength =
    focusedField === "body"
      ? body.length
      : focusedField === "summary"
        ? summary.length
        : 0;
  const toolbarHint =
    uploadingMedia > 0
      ? `Uploading ${uploadingMedia} file${uploadingMedia === 1 ? "" : "s"}…`
      : focusedField !== null
        ? `${focusedField === "body" ? "Body" : "Summary"} · ${focusedLength} chars`
        : "Markdown + safe HTML · media: library, upload, paste, drop, or https URL";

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
          onFocus={() => setFocusedField(null)}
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
          {preview ? (
            <button
              type="button"
              className={styles.button}
              aria-pressed={commentsOpen}
              data-testid="document-comments-toggle"
              onClick={() => {
                if (commentsOpen) {
                  closeCommentsWindow();
                } else {
                  openComments();
                }
              }}
            >
              Comments
            </button>
          ) : null}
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
            hint="Write Markdown documents with context, summary, comments, source, and tags; save them, and move them to the Recycle Bin."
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
            data-paper=""
            data-testid="document-preview"
            onContextMenu={handlePreviewContextMenu}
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
            <DocumentEditorToolbar
              disabled={focusedField === null}
              busy={busy}
              canUndo={focusedHistory.canUndo}
              canRedo={focusedHistory.canRedo}
              uploading={uploadingMedia}
              sourceShown={
                focusedField !== null && sourceFields[focusedField]
              }
              hint={toolbarHint}
              onUndo={undoFocused}
              onRedo={redoFocused}
              onFormat={wrapFocused}
              onColour={(colour) =>
                wrapFocused(`<span class="${colour}">`, "</span>", "text")
              }
              onAlign={wrapLinesFocused}
              onOpenMediaMenu={openMediaMenu}
              onImageUrl={insertImageUrl}
              onOpenMediaLibrary={() =>
                events.emit("pane.openRequested", { type: "media" })
              }
              onInsertLink={insertLink}
              onLinkSelectionToMedia={openMediaLinkPicker}
              onHorizontalRule={() => insertIntoFocused("\n\n---\n\n")}
              onBullets={() => prefixLinesFocused(() => "- ")}
              onNumbered={() =>
                prefixLinesFocused((index) => `${index + 1}. `)
              }
              onIndent={indentLinesFocused}
              onTrademark={() => insertIntoFocused("™")}
              onToggleSource={toggleSourceForFocused}
            />
            <input
              ref={mediaInputRef}
              type="file"
              accept={MEDIA_ACCEPT}
              multiple
              className={styles.mediaFileInput}
              data-testid="document-media-input"
              tabIndex={-1}
              onChange={handleMediaFilesPicked}
            />
            <section className={styles.details}>
              <button
                type="button"
                className={styles.detailsToggle}
                aria-expanded={detailsOpen}
                aria-controls={detailsId}
                data-testid="document-details-toggle"
                onClick={() => {
                  setDetailsOpen((current) => !current);
                  if (focusedField === "summary") {
                    setFocusedField(null);
                  }
                }}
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
                      onFocus={() => setFocusedField(null)}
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
                      onFocus={() => setFocusedField(null)}
                    />
                  </label>
                  <label className={styles.field}>
                    Folder
                    <select
                      value={folderId}
                      data-testid="document-folder"
                      onChange={(event) => setFolderId(event.target.value)}
                      onFocus={() => setFocusedField(null)}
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
                      onFocus={() => setFocusedField(null)}
                    />
                  </label>
                  <div className={styles.summaryField}>
                    <span className={styles.fieldLabel}>Summary</span>
                    <div className={styles.summaryEditor}>
                      <MarkdownFieldEditor
                        key={`summary-${documentId}`}
                        ref={summaryHandleRef}
                        fieldName="summary"
                        value={summary}
                        previewLinks={!sourceFields.summary}
                        rtl={false}
                        fontName={null}
                        fontSize={null}
                        placeholderText="Write a short summary… (optional)"
                        focusRequest={null}
                        onChange={(value) => setSummary(value)}
                        onFocus={() => setFocusedField("summary")}
                        onHistoryChange={(state) =>
                          updateHistory("summary", state)
                        }
                        onPasteHtml={(target, html) =>
                          handlePasteHtml("summary", target, html)
                        }
                        onPasteText={(target, text) =>
                          handlePasteText("summary", target, text)
                        }
                        onPasteFiles={(target, files) =>
                          insertMediaFromFiles(
                            { field: "summary", ...target },
                            files,
                          )
                        }
                        onDropFiles={(target, files) =>
                          insertMediaFromFiles(
                            { field: "summary", ...target },
                            files,
                          )
                        }
                        onOpenMediaLink={(mediaId, label) =>
                          setMediaLinkViewer({ mediaId, label })
                        }
                        onOpenExternalLink={(url) => {
                          void createPlatformAdapter().openExternal(url);
                        }}
                      />
                    </div>
                  </div>
                  <div className={styles.summaryField}>
                    <span className={styles.fieldLabel}>Comments</span>
                    <div className={styles.summaryEditor}>
                      <MarkdownFieldEditor
                        key={`comments-${documentId}`}
                        fieldName="comments"
                        value={comments}
                        previewLinks
                        rtl={false}
                        fontName={null}
                        fontSize={null}
                        placeholderText="Write comments… (optional)"
                        focusRequest={null}
                        onChange={(value) => changeComments(value)}
                        onFocus={() => setFocusedField(null)}
                        onPasteFiles={() => false}
                        onDropFiles={() => false}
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
                key={`body-${documentId}`}
                ref={bodyHandleRef}
                fieldName="body"
                value={body}
                previewLinks={!sourceFields.body}
                rtl={false}
                fontName={null}
                fontSize={null}
                placeholderText="Write Markdown…"
                focusRequest={
                  focusRequest?.field === "body" ? focusRequest : null
                }
                onChange={(value) => applyBody(value)}
                onFocus={() => setFocusedField("body")}
                onHistoryChange={(state) => updateHistory("body", state)}
                onPasteHtml={(target, html) =>
                  handlePasteHtml("body", target, html)
                }
                onPasteText={(target, text) =>
                  handlePasteText("body", target, text)
                }
                onPasteFiles={(target, files) =>
                  insertMediaFromFiles({ field: "body", ...target }, files)
                }
                onDropFiles={(target, files) =>
                  insertMediaFromFiles({ field: "body", ...target }, files)
                }
                onOpenMediaLink={(mediaId, label) =>
                  setMediaLinkViewer({ mediaId, label })
                }
                onOpenExternalLink={(url) => {
                  void createPlatformAdapter().openExternal(url);
                }}
              />
            </div>
          </div>
        )}
      </div>
      {mediaMenu !== null ? (
        <ContextMenu
          x={mediaMenu.x}
          y={mediaMenu.y}
          label="Insert media"
          container={panelRef.current}
          testId="document-media-menu"
          onClose={() => setMediaMenu(null)}
          items={[
            {
              label: "Choose from media library…",
              testId: "document-insert-from-library",
              onSelect: chooseMediaFromLibrary,
            },
            {
              label: "Upload from this device…",
              testId: "document-upload-media",
              onSelect: chooseMediaUpload,
            },
          ]}
        />
      ) : null}
      {mediaInsertTarget !== null ? (
        <MediaPickerDialog
          client={client}
          container={panelRef.current}
          mode="insert"
          onPick={insertPickedMedia}
          onClose={closeMediaInsertPicker}
        />
      ) : null}
      {mediaLinkTarget !== null ? (
        <MediaPickerDialog
          client={client}
          container={panelRef.current}
          onPick={linkMedia}
          onClose={closeMediaLinkPicker}
        />
      ) : null}
      {mediaLinkViewer !== null ? (
        <MediaLinkViewer
          mediaId={mediaLinkViewer.mediaId}
          label={mediaLinkViewer.label}
          container={panelRef.current}
          onClose={() => setMediaLinkViewer(null)}
        />
      ) : null}
      {caretMenu !== null ? (
        <CaretSymbolMenu
          x={caretMenu.x}
          y={caretMenu.y}
          container={panelRef.current}
          busy={caretMenu.busy}
          testId="document-caret-symbol-menu"
          items={
            preview
              ? [
                  {
                    label: "Open comments",
                    testId: "document-open-comments",
                    onSelect: openComments,
                  },
                ]
              : []
          }
          onInsert={(symbol) => {
            const target = caretMenu.target;
            if (caretMenu.busy) {
              return;
            }
            setCaretMenu((current) =>
              current !== null && !current.busy
                ? { ...current, busy: true }
                : current,
            );
            void Promise.resolve(target.insert(symbol)).finally(() => {
              setCaretMenu((latest) =>
                latest !== null && latest.busy === true ? null : latest,
              );
            });
          }}
          onClose={() => setCaretMenu(null)}
        />
      ) : null}
      {formatMenu !== null ? (
        <ContextMenu
          x={formatMenu.x}
          y={formatMenu.y}
          label="Selection"
          container={panelRef.current}
          testId="document-selection-menu"
          width={240}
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
              onInsertSymbol={(symbol) => {
                if (formatMenu.busy) {
                  return;
                }
                setFormatMenu((current) =>
                  current !== null && !current.busy
                    ? { ...current, busy: true }
                    : current,
                );
                void formatMenu.replace(symbol).finally(() => {
                  setFormatMenu((latest) =>
                    latest !== null && latest.busy === true ? null : latest,
                  );
                });
              }}
              onDismiss={() => setFormatMenu(null)}
            />
          }
          onClose={() => setFormatMenu(null)}
          items={
            preview
              ? [
                  {
                    label: "Open comments",
                    testId: "document-open-comments",
                    onSelect: openComments,
                  },
                ]
              : []
          }
        />
      ) : null}
      {previewMenu !== null ? (
        <ContextMenu
          x={previewMenu.x}
          y={previewMenu.y}
          label="Document"
          container={panelRef.current}
          testId="document-preview-menu"
          onClose={() => setPreviewMenu(null)}
          items={[
            {
              label: "Open comments",
              testId: "document-open-comments",
              onSelect: openComments,
            },
          ]}
        />
      ) : null}
      {preview && commentsOpen ? (
        <CommentsWindow
          value={comments}
          container={panelRef.current}
          onChange={changeComments}
          onClose={closeCommentsWindow}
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

import {
  defaultKeymap,
  history,
  historyKeymap,
  redo as redoCommand,
  redoDepth,
  undo as undoCommand,
  undoDepth,
} from "@codemirror/commands";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  keymap,
  placeholder,
} from "@codemirror/view";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import { linkPreviewExtensions } from "./markdownLinkPreview";
import styles from "./MarkdownFieldEditor.module.css";

export interface FieldEditorHandle {
  readonly selectionStart: number;
  readonly selectionEnd: number;
  focus(): void;
  setSelection(anchor: number, head?: number): void;
  requestMeasure(): void;
  getValue(): string;
  /**
   * Replace a document range as one command transaction. This is the preferred
   * way for toolbar, paste, and media insertion edits so they share the
   * editor's undo history with typing.
   */
  replaceRange(
    from: number,
    to: number,
    text: string,
    selection?: { anchor: number; head?: number },
    userEvent?: string,
  ): void;
  undo(): void;
  redo(): void;
}

export interface FieldFocusRequest {
  token: number;
  start: number;
  end?: number;
}

export interface MarkdownFieldEditorProps {
  fieldName: string;
  value: string;
  previewLinks: boolean;
  rtl: boolean;
  fontName: string | null;
  fontSize: number | null;
  placeholderText?: string;
  focusRequest: FieldFocusRequest | null;
  onChange(value: string, cursor?: number): void;
  onFocus(): void;
  /** Handle clipboard HTML (pasted diagrams); true suppresses the default. */
  onPasteHtml?(
    target: { start: number; end: number; snapshot: string },
    html: string,
  ): boolean;
  /** Handle plain-text paste; returning true suppresses the default paste. */
  onPasteText?(
    target: { start: number; end: number; snapshot: string },
    text: string,
  ): boolean;
  onPasteFiles(
    target: { start: number; end: number; snapshot: string },
    files: File[],
  ): boolean;
  onDropFiles(
    target: { start: number; end: number; snapshot: string },
    files: File[],
  ): boolean;
  onOpenMediaLink(mediaId: string, label: string): void;
  onOpenExternalLink(url: string): void;
  onHistoryChange?(state: { canUndo: boolean; canRedo: boolean }): void;
}

function filesFrom(data: DataTransfer | null): File[] {
  if (data === null) {
    return [];
  }
  return Array.from(data.items)
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}

/**
 * A source-preserving Markdown field editor. CodeMirror edits the same raw
 * Markdown string the textarea did; a link decoration hides only the bracket
 * and URL syntax, leaving the label editable and the value untouched.
 */
export const MarkdownFieldEditor = forwardRef<
  FieldEditorHandle,
  MarkdownFieldEditorProps
>(function MarkdownFieldEditor(
  {
    fieldName,
    value,
    previewLinks,
    rtl,
    fontName,
    fontSize,
    placeholderText,
    focusRequest,
    onChange,
    onFocus,
    onPasteHtml,
    onPasteText,
    onPasteFiles,
    onDropFiles,
    onOpenMediaLink,
    onOpenExternalLink,
    onHistoryChange,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [documentEpoch, setDocumentEpoch] = useState(0);
  const valueRef = useRef(value);
  valueRef.current = value;
  const callbacksRef = useRef({
    onChange,
    onFocus,
    onPasteHtml,
    onPasteText,
    onPasteFiles,
    onDropFiles,
    onOpenMediaLink,
    onOpenExternalLink,
    onHistoryChange,
  });
  callbacksRef.current = {
    onChange,
    onFocus,
    onPasteHtml,
    onPasteText,
    onPasteFiles,
    onDropFiles,
    onOpenMediaLink,
    onOpenExternalLink,
    onHistoryChange,
  };
  const lastHistoryRef = useRef({ canUndo: false, canRedo: false });
  const externalSyncRef = useRef(false);
  const pendingExternalRef = useRef<string | null>(null);
  const linkCompartmentRef = useRef(new Compartment());
  const placeholderCompartmentRef = useRef(new Compartment());

  const linkExtension = () =>
    linkPreviewExtensions({
      onOpenMediaLink: (mediaId, label) =>
        callbacksRef.current.onOpenMediaLink(mediaId, label),
      onOpenExternalLink: (url) => callbacksRef.current.onOpenExternalLink(url),
    });

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const previous = viewRef.current;
    const hadFocus = previous?.hasFocus ?? false;
    const oldSelection = previous?.state.selection.main;
    previous?.destroy();
    host.replaceChildren();

    const view = new EditorView({
      state: EditorState.create({
        doc: valueRef.current,
        // A field that has not been focused yet starts typing at its end.
        selection: { anchor: valueRef.current.length },
        extensions: [
          EditorView.lineWrapping,
          drawSelection(),
          EditorView.contentAttributes.of({
            "aria-label": fieldName,
            "aria-multiline": "true",
            "data-field-editor": "true",
            "data-field-name": fieldName,
          }),
          EditorView.updateListener.of((update) => {
            const historyState = {
              canUndo: undoDepth(update.state) > 0,
              canRedo: redoDepth(update.state) > 0,
            };
            if (
              historyState.canUndo !== lastHistoryRef.current.canUndo ||
              historyState.canRedo !== lastHistoryRef.current.canRedo
            ) {
              lastHistoryRef.current = historyState;
              callbacksRef.current.onHistoryChange?.(historyState);
            }
            if (!update.docChanged) {
              return;
            }
            const doc = update.state.doc.toString();
            update.view.contentDOM.dataset.fieldValue = doc;
            if (!externalSyncRef.current) {
              callbacksRef.current.onChange(
                doc,
                update.state.selection.main.head,
              );
            }
          }),
          EditorView.domEventHandlers({
            focus: () => {
              callbacksRef.current.onFocus();
              return false;
            },
            paste: (event, view) => {
              const selection = view.state.selection.main;
              const target = {
                start: selection.from,
                end: selection.to,
                snapshot: view.state.doc.toString(),
              };
              const files = filesFrom(event.clipboardData);
              if (files.length > 0) {
                const handled = callbacksRef.current.onPasteFiles(
                  target,
                  files,
                );
                if (handled) {
                  event.preventDefault();
                  return true;
                }
                return false;
              }
              const html = event.clipboardData?.getData("text/html") ?? "";
              if (
                html &&
                (callbacksRef.current.onPasteHtml?.(target, html) ?? false)
              ) {
                event.preventDefault();
                return true;
              }
              const text = event.clipboardData?.getData("text/plain") ?? "";
              if (!text) {
                return false;
              }
              const handled =
                callbacksRef.current.onPasteText?.(target, text) ?? false;
              if (handled) {
                event.preventDefault();
                return true;
              }
              return false;
            },
            dragover: (event) => {
              if (event.dataTransfer?.types.includes("Files")) {
                event.preventDefault();
                return true;
              }
              return false;
            },
            drop: (event, view) => {
              const files = Array.from(event.dataTransfer?.files ?? []);
              if (files.length === 0) {
                return false;
              }
              const position =
                view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                view.state.selection.main.head;
              const handled = callbacksRef.current.onDropFiles(
                {
                  start: position,
                  end: position,
                  snapshot: view.state.doc.toString(),
                },
                files,
              );
              if (handled) {
                event.preventDefault();
                return true;
              }
              return false;
            },
          }),
          history(),
          keymap.of([
            ...historyKeymap,
            { key: "Mod-Shift-z", run: redoCommand, preventDefault: true },
            ...defaultKeymap,
          ]),
          placeholderCompartmentRef.current.of(
            placeholderText ? placeholder(placeholderText) : [],
          ),
          linkCompartmentRef.current.of(
            previewLinks ? linkExtension() : [],
          ),
        ],
      }),
    });

    viewRef.current = view;
    host.appendChild(view.dom);
    pendingExternalRef.current = null;
    lastHistoryRef.current = { canUndo: false, canRedo: false };
    callbacksRef.current.onHistoryChange?.({
      canUndo: false,
      canRedo: false,
    });
    const onCompositionEnd = (): void => {
      queueMicrotask(() => {
        if (viewRef.current !== view) {
          return;
        }
        const pending = pendingExternalRef.current;
        if (pending === null || view.composing) {
          return;
        }
        pendingExternalRef.current = null;
        const doc = view.state.doc.toString();
        if (doc === pending) {
          return;
        }
        externalSyncRef.current = true;
        try {
          view.dispatch({
            changes: { from: 0, to: doc.length, insert: pending },
            annotations: Transaction.addToHistory.of(false),
          });
        } finally {
          externalSyncRef.current = false;
        }
      });
    };
    view.contentDOM.addEventListener("compositionend", onCompositionEnd);
    view.contentDOM.dataset.fieldValue = valueRef.current;
    (
      view.contentDOM as HTMLElement & { __cmView?: EditorView }
    ).__cmView = view;

    if (oldSelection !== undefined) {
      const max = view.state.doc.length;
      view.dispatch({
        selection: {
          anchor: Math.min(oldSelection.anchor, max),
          head: Math.min(oldSelection.head, max),
        },
        annotations: Transaction.addToHistory.of(false),
      });
    }
    if (hadFocus) {
      view.focus();
    }

    return () => {
      view.contentDOM.removeEventListener("compositionend", onCompositionEnd);
      view.destroy();
      if (viewRef.current === view) {
        viewRef.current = null;
      }
      host.replaceChildren();
    };
    // The view is recreated only for a different field/document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentEpoch, fieldName, placeholderText]);

  useEffect(() => {
    const view = viewRef.current;
    if (view === null) {
      return;
    }
    view.dispatch({
      effects: linkCompartmentRef.current.reconfigure(
        previewLinks ? linkExtension() : [],
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewLinks]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (view === null) {
      return;
    }
    const doc = view.state.doc.toString();
    if (doc === value) {
      pendingExternalRef.current = null;
      return;
    }
    if (view.composing) {
      // Applying during IME composition would discard the in-flight text;
      // keep the newest external value and apply it once composition ends.
      pendingExternalRef.current = value;
      return;
    }
    pendingExternalRef.current = null;
    externalSyncRef.current = true;
    try {
      view.dispatch({
        changes: { from: 0, to: doc.length, insert: value },
        annotations: Transaction.addToHistory.of(false),
      });
    } finally {
      externalSyncRef.current = false;
    }
  }, [value]);

  useEffect(() => {
    if (focusRequest === null) {
      return;
    }
    const view = viewRef.current;
    if (view === null) {
      return;
    }
    const max = view.state.doc.length;
    const start = Math.max(0, Math.min(focusRequest.start, max));
    const end = Math.max(
      start,
      Math.min(focusRequest.end ?? start, max),
    );
    view.focus();
    view.dispatch({ selection: { anchor: start, head: end } });
  }, [documentEpoch, focusRequest]);

  useEffect(() => {
    const host = hostRef.current;
    let current = host?.ownerDocument ?? null;
    const timer = window.setInterval(() => {
      const next = hostRef.current?.ownerDocument ?? null;
      if (next !== null && next !== current) {
        current = next;
        setDocumentEpoch((epoch) => epoch + 1);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      get selectionStart() {
        return viewRef.current?.state.selection.main.from ?? 0;
      },
      get selectionEnd() {
        return viewRef.current?.state.selection.main.to ?? 0;
      },
      focus() {
        viewRef.current?.focus();
      },
      setSelection(anchor: number, head?: number) {
        const view = viewRef.current;
        if (view === null) {
          return;
        }
        const max = view.state.doc.length;
        const start = Math.max(0, Math.min(anchor, max));
        const end = Math.max(start, Math.min(head ?? start, max));
        view.dispatch({ selection: { anchor: start, head: end } });
      },
      requestMeasure() {
        viewRef.current?.requestMeasure();
      },
      getValue() {
        return viewRef.current?.state.doc.toString() ?? "";
      },
      replaceRange(from, to, text, selection, userEvent = "input") {
        const view = viewRef.current;
        if (view === null) {
          return;
        }
        const length = view.state.doc.length;
        const boundedFrom = Math.max(0, Math.min(from, length));
        const boundedTo = Math.max(boundedFrom, Math.min(to, length));
        const nextLength =
          length - (boundedTo - boundedFrom) + text.length;
        const clamp = (value: number) =>
          Math.max(0, Math.min(value, nextLength));
        const nextSelection =
          selection === undefined
            ? undefined
            : {
                anchor: clamp(selection.anchor),
                head: clamp(selection.head ?? selection.anchor),
              };
        view.dispatch({
          changes: { from: boundedFrom, to: boundedTo, insert: text },
          ...(nextSelection === undefined
            ? {}
            : { selection: nextSelection }),
          userEvent,
        });
      },
      undo() {
        const view = viewRef.current;
        if (view === null) {
          return;
        }
        undoCommand({
          state: view.state,
          dispatch: (transaction) => view.dispatch(transaction),
        });
      },
      redo() {
        const view = viewRef.current;
        if (view === null) {
          return;
        }
        redoCommand({
          state: view.state,
          dispatch: (transaction) => view.dispatch(transaction),
        });
      },
    }),
    [],
  );

  const style = {
    direction: rtl ? "rtl" : "ltr",
    "--field-font": fontName ?? undefined,
    "--field-size": fontSize ? `${fontSize}px` : undefined,
  } as CSSProperties;

  return (
    <div
      ref={hostRef}
      className={styles.fieldEditor}
      data-paper=""
      data-field-name={fieldName}
      style={style}
    />
  );
});

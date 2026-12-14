import {
  FsrsCardsApiError,
  type DeckOut,
  type FsrsCardsClient,
  type NoteTypeOut,
} from "@fsrs-cards/api-client";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { deckPathLabel } from "../deckPath";
import type { WorkbenchEventEmitter } from "../events";
import { documentFloatingWindowStack } from "../floatingWindowStack";
import type { NoteEditorComposeSeed } from "../noteEditorComposeSeed";
import {
  ownerDocumentOf,
  ownerWindowOf,
  portalTargetOf,
} from "../portalTarget";
import { HelpButton } from "../HelpButton";
import {
  isCloseShortcutEvent,
  isSaveShortcutEvent,
} from "../saveShortcut";
import {
  applyTextInsertion,
  captureTextInsertion,
  joinMediaMarkdown,
  mediaAltFromName,
  mediaRejectionHint,
  pickMediaFiles,
  stripMediaReferences,
  type TextInsertionTarget,
} from "../../media/editorMedia";
import { useMediaContext } from "../../media/MediaContext";
import { extractPastedDiagrams } from "../../media/pastedDiagram";
import { pastedHtmlToMarkdown } from "../../media/pastedHtml";
import { normalizePastedDollarMath } from "../../media/pastedMath";
import { getCapturePreferences } from "../../noteTypes/capturePreferences";
import { parseCaptureSyntax } from "../../noteTypes/captureSyntax";
import {
  insertClozeDeletion,
  quickAddTypes,
  resolveQuickAddType,
} from "../../noteTypes/quickAdd";
import type { QuickNoteText } from "./selectionCapture";
import {
  answerField,
  buildFastAddFields,
  buildFastAddPayload,
  fastAddKeyAction,
  humanizeFieldName,
  isEmptyFastAddDraft,
  MAX_TAG_LENGTH,
  mergeFastAddTags,
  parseFastAddTags,
  questionField,
  resolveFastAddDeckId,
  validateFastAddDraft,
  type FastAddDraft,
  type FastAddValidation,
} from "./fastAdd";
import {
  clearFastAddDraft,
  loadFastAddDraft,
  saveFastAddDraft,
} from "./fastAddDraft";
import {
  loadLastFastAddDeck,
  loadLastFastAddType,
  saveLastFastAddDeck,
  saveLastFastAddType,
} from "./fastAddPreferences";
import {
  prepareFastAddCapture,
  type FastAddCaptureNotice,
} from "./fastAddCapture";
import styles from "./FastAddDialog.module.css";
import { useTagSuggestions } from "../../tagSuggestions/useTagSuggestions";

interface FormError {
  message: string;
  field: FastAddValidation["field"] | "load" | null;
}

type FastAddField = "question" | "answer";

type CaptureNotice =
  | { kind: FastAddCaptureNotice }
  | {
      kind: "auto-switch";
      previousTypeId: string | null;
      previousQuestion: string;
      previousAnswer: string;
    };

type SelectionNotice =
  | { kind: "applied"; selection: QuickNoteText }
  | { kind: "available"; selection: QuickNoteText };

export interface FastAddHandle {
  /** Return focus to the question field, for a repeated Quick Add chord. */
  focusQuestion(): void;
}

export interface FastAddDialogProps {
  open: boolean;
  client: FsrsCardsClient;
  events: WorkbenchEventEmitter;
  userId: string;
  initialDeckId: string | null;
  /** Study text selected when the dialog opened, if any. */
  selection: QuickNoteText | null;
  /** The body of the document that owns this open dialog (a popout or main). */
  container: Element | null;
  onClose: () => void;
  /** Open the full editor blank, or carry this Quick Note draft into it. */
  onOpenEditor: (seed?: NoteEditorComposeSeed) => void;
}

export const FastAddDialog = forwardRef<FastAddHandle, FastAddDialogProps>(
  function FastAddDialog(
    {
      open,
      client,
      events,
      userId,
      initialDeckId,
      selection,
      container,
      onClose,
      onOpenEditor,
    },
    ref,
  ) {
  const [types, setTypes] = useState<NoteTypeOut[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState<string | null>(null);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [deckId, setDeckId] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [tagsTouched, setTagsTouched] = useState(false);
  const [removedSuggestions, setRemovedSuggestions] = useState<Set<string>>(
    () => new Set(),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(0);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [typeManuallyChosen, setTypeManuallyChosen] = useState(false);
  const [captureNotice, setCaptureNotice] = useState<CaptureNotice | null>(
    null,
  );
  const [selectionNotice, setSelectionNotice] =
    useState<SelectionNotice | null>(null);

  const media = useMediaContext();
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const deckRef = useRef<HTMLSelectElement>(null);
  const tagsRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const inertedRef = useRef<HTMLElement[]>([]);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const savingRef = useRef(false);
  const openRef = useRef(open);
  const pendingUploadsRef = useRef(0);
  const ownerDoc = ownerDocumentOf(container);
  const ownerWin = ownerWindowOf(container);

  useImperativeHandle(
    ref,
    () => ({
      focusQuestion() {
        questionRef.current?.focus({ preventScroll: true });
      },
    }),
    [],
  );

  const availableTypes = useMemo(() => quickAddTypes(types), [types]);
  const type = useMemo(
    () => resolveQuickAddType(types, selectedTypeId),
    [types, selectedTypeId],
  );
  const isCloze = type?.kind === "cloze";
  const first = type ? questionField(type) : undefined;
  const second = type ? answerField(type) : undefined;
  const questionLabel = first ? humanizeFieldName(first.name) : "Question";
  const answerLabel = second ? humanizeFieldName(second.name) : "Answer";
  const questionPlaceholder = isCloze
    ? "Text with {{c1::cloze deletions}} or ==answer|hint=="
    : "Question";

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const deckOptions = useMemo(
    () =>
      decks.map((deck) => ({
        id: deck.deck_id,
        label: deckPathLabel(deck, deckById),
      })),
    [decks, deckById],
  );
  const deckLabel =
    deckOptions.find((option) => option.id === deckId)?.label ?? "deck";

  const draft: FastAddDraft = {
    question,
    answer,
    tagsText,
    deckId,
    typeId: selectedTypeId,
  };

  // Restore the unsaved draft for this profile, once.
  const restoredUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (restoredUserRef.current === userId) {
      return;
    }
    restoredUserRef.current = userId;
    const stored = loadFastAddDraft(userId);
    if (stored) {
      setQuestion(stored.question);
      setAnswer(stored.answer);
      setTagsText(stored.tagsText);
      setDeckId((current) => current || stored.deckId);
      if (stored.typeId) {
        setSelectedTypeId(stored.typeId);
      }
    }
  }, [userId]);

  useEffect(() => {
    if (isEmptyFastAddDraft(draft)) {
      clearFastAddDraft(userId);
    } else {
      saveFastAddDraft(userId, draft);
    }
  }, [userId, question, answer, tagsText, deckId, selectedTypeId]);

  const loadReferenceData = useCallback(async () => {
    try {
      const [nextTypes, nextDecks] = await Promise.all([
        client.listNoteTypes(),
        client.listDecks(),
      ]);
      setTypes(nextTypes);
      setDecks(nextDecks);
      setLoadError(false);
      setLoaded(true);
      const available = quickAddTypes(nextTypes);
      setSelectedTypeId((current) => {
        if (current && available.some((item) => item.note_type_id === current)) {
          return current;
        }
        const remembered = loadLastFastAddType(userId);
        if (
          remembered &&
          available.some((item) => item.note_type_id === remembered)
        ) {
          return remembered;
        }
        return available[0]?.note_type_id ?? null;
      });
      setDeckId((current) => {
        const context = initialDeckId;
        if (context && nextDecks.some((deck) => deck.deck_id === context)) {
          return context;
        }
        if (current && nextDecks.some((deck) => deck.deck_id === current)) {
          return current;
        }
        return resolveFastAddDeckId(nextDecks, {
          contextDeckId: initialDeckId,
          lastUsedDeckId: loadLastFastAddDeck(userId),
        });
      });
    } catch {
      setLoadError(true);
      setLoaded(true);
    }
  }, [client, initialDeckId, userId]);

  useEffect(() => {
    if (open) {
      void loadReferenceData();
    }
  }, [open, loadReferenceData]);

  // Focus the question and remember where focus was before opening. A study
  // selection fills an empty question once; otherwise it waits behind a chip so
  // it can never overwrite a draft.
  useEffect(() => {
    if (open && !openRef.current) {
      restoreFocusRef.current =
        ownerDoc.activeElement instanceof HTMLElement
          ? ownerDoc.activeElement
          : null;
      setError(null);
      setMediaNotice(null);
      setTypeManuallyChosen(false);
      setCaptureNotice(null);
      setSelectionNotice(null);
      if (selection !== null) {
        const current = question.trim();
        if (current === "") {
          setQuestion(selection.text);
          setSelectionNotice({ kind: "applied", selection });
        } else if (current === selection.text.trim()) {
          setSelectionNotice({ kind: "applied", selection });
        } else {
          setSelectionNotice({ kind: "available", selection });
        }
      }
      ownerWin.setTimeout(
        () => questionRef.current?.focus({ preventScroll: true }),
        0,
      );
    }
    openRef.current = open;
  }, [open, ownerDoc, ownerWin, question, selection]);

  // Auto-grow both textareas with their text; CSS caps the height.
  useLayoutEffect(() => {
    for (const element of [questionRef.current, answerRef.current]) {
      if (!element) {
        continue;
      }
      element.style.height = "auto";
      element.style.height = `${element.scrollHeight}px`;
    }
  }, [question, answer, open, type?.note_type_id]);

  useEffect(() => {
    if (!savedMessage) {
      return;
    }
    const timer = setTimeout(() => setSavedMessage(null), 2600);
    return () => clearTimeout(timer);
  }, [savedMessage]);

  const suggestionFields = useMemo(() => {
    const fields: Record<string, string> = {};
    if (first) {
      fields[first.name] = stripMediaReferences(question);
    }
    if (second) {
      fields[second.name] = stripMediaReferences(answer);
    }
    return fields;
  }, [first, second, question, answer]);

  const suggestions = useTagSuggestions({
    client,
    open,
    noteType: type?.key ?? null,
    fields: suggestionFields,
  });

  const typedTagKeys = useMemo(
    () => new Set(parseFastAddTags(tagsText).map((tag) => tag.toLowerCase())),
    [tagsText],
  );
  const visibleSuggestions = suggestions.tags.filter(
    (tag) =>
      !removedSuggestions.has(tag.name.toLowerCase()) &&
      !typedTagKeys.has(tag.name.toLowerCase()),
  );
  const includeSuggestions = !tagsTouched;
  const suggestedDecks = suggestions.decks
    .filter((deck) => deck.deck_id !== deckId)
    .map((deck) => deckById.get(deck.deck_id))
    .filter((deck): deck is DeckOut => deck !== undefined)
    .map((deck) => ({
      deck,
      label: deckPathLabel(deck, deckById),
    }));

  const selectType = useCallback(
    (noteTypeId: string) => {
      setSelectedTypeId(noteTypeId);
      saveLastFastAddType(userId, noteTypeId);
      setTypeManuallyChosen(true);
      setCaptureNotice(null);
      setError(null);
      const nextType = availableTypes.find(
        (item) => item.note_type_id === noteTypeId,
      );
      if (nextType?.kind === "cloze" && getCapturePreferences().clozeSugar) {
        const converted = parseCaptureSyntax(question, {
          cloze: true,
          split: false,
        });
        if (converted.changed) {
          setQuestion(converted.text);
        }
      }
      ownerWin.setTimeout(() => {
        const element = questionRef.current;
        if (!element) {
          return;
        }
        element.focus({ preventScroll: true });
        const end = element.value.length;
        element.setSelectionRange(end, end);
      }, 0);
    },
    [availableTypes, ownerWin, question, userId],
  );

  function insertCloze() {
    const element = questionRef.current;
    if (!element) {
      return;
    }
    const result = insertClozeDeletion(
      question,
      element.selectionStart,
      element.selectionEnd,
    );
    setQuestion(result.value);
    if (error?.field === "question") {
      setError(null);
    }
    ownerWin.requestAnimationFrame(() => {
      const target = questionRef.current;
      if (!target) {
        return;
      }
      target.focus({ preventScroll: true });
      target.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  function focusQuestionAt(position: number) {
    ownerWin.requestAnimationFrame(() => {
      const element = questionRef.current;
      if (!element) {
        return;
      }
      element.focus({ preventScroll: true });
      element.setSelectionRange(position, position);
    });
  }

  function clearCapturedSelection() {
    setQuestion("");
    setSelectionNotice(null);
    if (error?.field === "question") {
      setError(null);
    }
    focusQuestionAt(0);
  }

  function insertCapturedSelection() {
    if (selectionNotice?.kind !== "available") {
      return;
    }
    const element = questionRef.current;
    const focused = element !== null && ownerDoc.activeElement === element;
    const start = focused ? element.selectionStart : question.length;
    const end = focused ? element.selectionEnd : question.length;
    const before = question.slice(0, start);
    const after = question.slice(end);
    const leading = before !== "" && !/\s$/.test(before) ? " " : "";
    const trailing = after !== "" && !/^\s/.test(after) ? " " : "";
    const text = `${before}${leading}${selectionNotice.selection.text}${trailing}${after}`;
    setQuestion(text);
    setSelectionNotice(null);
    if (error?.field === "question") {
      setError(null);
    }
    focusQuestionAt(
      start + leading.length + selectionNotice.selection.text.length,
    );
  }

  function captureTarget(
    field: FastAddField,
    element: HTMLTextAreaElement,
  ): TextInsertionTarget {
    const value = field === "question" ? question : answer;
    if (ownerDoc.activeElement !== element) {
      // A drop can target an unfocused field; append instead of using a stale
      // or zero selection range.
      return { start: value.length, end: value.length, snapshot: value };
    }
    return captureTextInsertion(element, value);
  }

  function insertMediaAt(
    field: FastAddField,
    target: TextInsertionTarget,
    markdown: string,
  ) {
    let caret = 0;
    const apply = (current: string) => {
      const result = applyTextInsertion(current, target, markdown);
      caret = result.caret;
      return result.value;
    };
    if (field === "question") {
      setQuestion(apply);
    } else {
      setAnswer(apply);
    }
    ownerWin.requestAnimationFrame(() => {
      const element =
        field === "question" ? questionRef.current : answerRef.current;
      // Do not steal focus if the user moved on while the upload was running.
      if (element && ownerDoc.activeElement === element) {
        element.setSelectionRange(caret, caret);
      }
    });
  }

  /**
   * Insert pasted text, running the capture shortcuts first and normalizing
   * Obsidian-style `$...$` math. Returns false when the browser should perform
   * its normal plain-text paste instead.
   */
  function insertPastedText(
    field: FastAddField,
    element: HTMLTextAreaElement,
    text: string,
    force = false,
  ): boolean {
    const value = normalizePastedDollarMath(text);
    if (field === "answer") {
      if (value === text && !force) {
        return false;
      }
      insertMediaAt("answer", captureTarget("answer", element), value);
      return true;
    }
    const target = captureTarget("question", element);
    const next = `${target.snapshot.slice(0, target.start)}${value}${target.snapshot.slice(target.end)}`;
    const result = prepareFastAddCapture({
      question: next,
      answer,
      type,
      types: availableTypes,
      preferences: getCapturePreferences(),
      allowAutoSwitch: !typeManuallyChosen,
      source: "paste",
      cursor: target.start + value.length,
    });
    if (result.handled) {
      applyCaptureResult(result, {
        typeId: type?.note_type_id ?? null,
        question: next,
        answer,
      });
      return true;
    }
    if (result.notice) {
      setCaptureNotice({ kind: result.notice });
    }
    if (value === text && !force) {
      return false;
    }
    insertMediaAt("question", target, value);
    return true;
  }

  function adjustUploads(delta: number) {
    pendingUploadsRef.current = Math.max(
      0,
      pendingUploadsRef.current + delta,
    );
    setUploadingMedia(pendingUploadsRef.current);
  }

  async function uploadMediaFiles(
    field: FastAddField,
    target: TextInsertionTarget,
    files: readonly File[],
  ) {
    if (media === null) {
      setMediaNotice("Media uploads are unavailable.");
      return;
    }
    adjustUploads(files.length);
    try {
      type Uploaded = { alt: string; mediaId: string };
      const results: PromiseSettledResult<Uploaded>[] = new Array(files.length);
      let next = 0;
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
            media.putLocal(uploaded.media_id, file, uploaded.mime_type);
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
        insertMediaAt(field, target, joinMediaMarkdown(successes));
        events.emit("media.changed", {
          mediaIds: successes.map((entry) => entry.mediaId),
          deleted: false,
        });
      }
      if (failures > 0) {
        const text =
          failures === 1 && firstFailure instanceof Error
            ? firstFailure.message
            : failures === 1
              ? "One media upload failed."
              : `${failures} media uploads failed.`;
        if (openRef.current) {
          setMediaNotice(text);
        } else {
          events.emit("status.hint", { text });
        }
      }
    } finally {
      adjustUploads(-files.length);
    }
  }

  function attachMedia(
    field: FastAddField,
    element: HTMLTextAreaElement,
    files: readonly File[],
  ): boolean {
    if (files.length === 0) {
      return false;
    }
    if (savingRef.current) {
      setMediaNotice("The note is saving; add the media after it saves.");
      return true;
    }
    const target = captureTarget(field, element);
    const { accepted, rejected } = pickMediaFiles(files);
    setMediaNotice(mediaRejectionHint(rejected));
    if (accepted.length > 0) {
      void uploadMediaFiles(field, target, accepted);
    }
    return true;
  }

  function mediaHandlers(field: FastAddField) {
    return {
      onPaste: (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
        const files = Array.from(event.clipboardData.items)
          .filter((item) => item.kind === "file")
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null);
        if (attachMedia(field, event.currentTarget, files)) {
          event.preventDefault();
          return;
        }
        const html = event.clipboardData.getData("text/html");
        if (html) {
          const pasted = extractPastedDiagrams(html);
          if (pasted.status !== "none") {
            if (pasted.files.length > 0) {
              attachMedia(field, event.currentTarget, pasted.files);
            } else {
              setMediaNotice(
                "That diagram could not be captured; copy it as an image instead.",
              );
            }
            event.preventDefault();
            return;
          }
          const markdown = pastedHtmlToMarkdown(html);
          if (markdown !== null) {
            insertPastedText(field, event.currentTarget, markdown, true);
            event.preventDefault();
            return;
          }
        }
        const text = event.clipboardData.getData("text/plain");
        if (!text) {
          return;
        }
        if (insertPastedText(field, event.currentTarget, text)) {
          event.preventDefault();
        }
      },
      onDragOver: (event: ReactDragEvent<HTMLTextAreaElement>) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
        }
      },
      onDrop: (event: ReactDragEvent<HTMLTextAreaElement>) => {
        const files = Array.from(event.dataTransfer.files);
        if (attachMedia(field, event.currentTarget, files)) {
          event.preventDefault();
        }
      },
    };
  }

  const focusField = useCallback((field: FastAddValidation["field"]) => {
    const target =
      field === "question"
        ? questionRef.current
        : field === "answer"
          ? (answerRef.current ?? questionRef.current)
          : field === "deck"
            ? deckRef.current
            : tagsRef.current;
    target?.focus();
  }, []);

  const close = useCallback(() => {
    // Focus cannot land on an inert element, so give the background back
    // before returning focus to wherever Quick Add was opened from.
    for (const element of inertedRef.current) {
      element.inert = false;
    }
    inertedRef.current = [];
    const target = restoreFocusRef.current;
    if (target?.isConnected) {
      target.focus({ preventScroll: true });
    } else {
      ownerDoc
        .querySelector<HTMLElement>('[data-testid="add-note-shortcut"]')
        ?.focus({ preventScroll: true });
    }
    onClose();
  }, [onClose, ownerDoc]);

  // Escape closes only the topmost floating surface in this document. The
  // capture listener runs before a DialogFrame or FloatingWindow bubble
  // listener, so an inherited modal stays open underneath Quick Add.
  useEffect(() => {
    if (!open) {
      return;
    }
    const handle = documentFloatingWindowStack.register(ownerDoc, close);
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        !handle.isTop()
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    ownerDoc.addEventListener("keydown", onKeyDown, true);
    return () => {
      ownerDoc.removeEventListener("keydown", onKeyDown, true);
      handle.remove();
    };
  }, [close, open, ownerDoc]);

  // Quick Add is modal. Inert the rest of its document, and the main window
  // too when a popout hosts it, so neither a panel nor a modal underneath can
  // take focus or a screen reader's cursor while the window is open.
  useEffect(() => {
    if (!open) {
      return;
    }
    const portalRoot = backdropRef.current;
    if (!portalRoot) {
      return;
    }
    const documents = new Set<Document>([ownerDoc]);
    if (typeof document !== "undefined" && ownerDoc !== document) {
      documents.add(document);
    }
    const changed: HTMLElement[] = [];
    for (const doc of documents) {
      for (const child of Array.from(doc.body.children)) {
        if (child === portalRoot || child.tagName === "SCRIPT") {
          continue;
        }
        const element = child as HTMLElement;
        if (typeof element.inert !== "boolean" || element.inert) {
          continue;
        }
        element.inert = true;
        changed.push(element);
      }
    }
    inertedRef.current = changed;
    return () => {
      for (const element of changed) {
        element.inert = false;
      }
      if (inertedRef.current === changed) {
        inertedRef.current = [];
      }
    };
  }, [open, ownerDoc]);

  const applyCaptureResult = useCallback(
    (
      result: ReturnType<typeof prepareFastAddCapture>,
      previous: {
        typeId: string | null;
        question: string;
        answer: string;
      },
    ) => {
      if (!result.handled) {
        if (result.notice) {
          setCaptureNotice({ kind: result.notice });
        }
        return;
      }
      setQuestion(result.question);
      setAnswer(result.answer);
      if (result.switched && result.type) {
        setSelectedTypeId(result.type.note_type_id);
        setCaptureNotice({
          kind: "auto-switch",
          previousTypeId: previous.typeId,
          previousQuestion: previous.question,
          previousAnswer: previous.answer,
        });
      } else {
        setCaptureNotice(null);
      }
      if (result.cursor !== null) {
        const cursor = result.cursor;
        ownerWin.requestAnimationFrame(() => {
          const element = questionRef.current;
          if (!element) {
            return;
          }
          const position = Math.min(cursor, element.value.length);
          element.setSelectionRange(position, position);
        });
      }
    },
    [ownerWin],
  );

  function undoCaptureSwitch() {
    if (captureNotice?.kind !== "auto-switch") {
      return;
    }
    if (captureNotice.previousTypeId) {
      setSelectedTypeId(captureNotice.previousTypeId);
    }
    setQuestion(captureNotice.previousQuestion);
    setAnswer(captureNotice.previousAnswer);
    setCaptureNotice(null);
    setTypeManuallyChosen(false);
    const length = captureNotice.previousQuestion.length;
    ownerWin.requestAnimationFrame(() => {
      const element = questionRef.current;
      if (element) {
        element.focus({ preventScroll: true });
        element.setSelectionRange(length, length);
      }
    });
  }

  function switchToCloze() {
    const clozeType = availableTypes.find((item) => item.kind === "cloze");
    if (!clozeType) {
      return;
    }
    selectType(clozeType.note_type_id);
    setCaptureNotice(null);
  }

  function captureNoticeMessage(notice: CaptureNotice): string {
    switch (notice.kind) {
      case "auto-switch":
        return "Switched to Cloze for the ==...== shortcut.";
      case "manual-type":
        return "Cloze syntax detected. Switch to Cloze to use it.";
      case "no-cloze":
        return "Cloze syntax needs a Cloze note type. Mark one for Quick note or use the full editor.";
      case "cloze-answer":
        return "Cloze syntax was left as text because the answer field is not empty.";
      case "split-answer":
        return "Q/A split was left as text because the answer field is not empty.";
    }
  }

  const save = useCallback(
    async (closeAfter: boolean) => {
      if (savingRef.current) {
        return;
      }
      if (pendingUploadsRef.current > 0) {
        return;
      }
      const prepared = prepareFastAddCapture({
        question,
        answer,
        type,
        types: availableTypes,
        preferences: getCapturePreferences(),
        allowAutoSwitch: !typeManuallyChosen,
        source: "save",
      });
      const effectiveType = prepared.type ?? type;
      if (!effectiveType) {
        setError({
          field: null,
          message:
            "Fast Add needs a basic or cloze note type whose extra fields are optional.",
        });
        return;
      }
      if (prepared.handled || prepared.notice) {
        applyCaptureResult(prepared, {
          typeId: type?.note_type_id ?? null,
          question,
          answer,
        });
      }
      const effectiveDraft: FastAddDraft = {
        question: prepared.question,
        answer: prepared.answer,
        tagsText,
        deckId,
      };
      const hasDeck = decks.some((deck) => deck.deck_id === deckId);
      const validation = validateFastAddDraft(
        effectiveType,
        effectiveDraft,
        hasDeck,
      );
      if (validation) {
        setError(validation);
        focusField(validation.field);
        return;
      }
      const tags = mergeFastAddTags(
        tagsText,
        visibleSuggestions.map((tag) => tag.name),
        removedSuggestions,
        includeSuggestions,
      );
      for (const tag of tags) {
        if (tag.length > MAX_TAG_LENGTH) {
          setError({
            field: "tags",
            message: `Tags must be at most ${MAX_TAG_LENGTH} characters.`,
          });
          focusField("tags");
          return;
        }
      }

      savingRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const created = await client.createNote(
          buildFastAddPayload(effectiveType, effectiveDraft, tags),
        );
        events.emit("note.saved", { noteId: created.note_id });
        events.emit("cards.changed", {});
        saveLastFastAddDeck(userId, deckId);
        clearFastAddDraft(userId);
        setQuestion("");
        setAnswer("");
        setTagsText("");
        setTagsTouched(false);
        setRemovedSuggestions(new Set());
        setMediaNotice(null);
        setCaptureNotice(null);
        setSelectionNotice(null);
        setTypeManuallyChosen(false);
        setSavedMessage(`Saved to ${deckLabel}`);
        if (closeAfter) {
          close();
        } else {
          ownerWin.setTimeout(
            () => questionRef.current?.focus({ preventScroll: true }),
            0,
          );
        }
      } catch (caught) {
        if (caught instanceof FsrsCardsApiError) {
          if (caught.status === 404) {
            setError({
              field: "deck",
              message:
                "That deck or note type no longer exists. Choose another deck.",
            });
            void loadReferenceData();
            deckRef.current?.focus();
          } else {
            setError({ field: null, message: caught.message });
          }
        } else {
          setError({
            field: null,
            message: "Could not reach the local library. Draft kept.",
          });
        }
      } finally {
        savingRef.current = false;
        setBusy(false);
      }
    },
    [
      applyCaptureResult,
      availableTypes,
      client,
      close,
      deckId,
      deckLabel,
      decks,
      events,
      focusField,
      includeSuggestions,
      loadReferenceData,
      ownerWin,
      removedSuggestions,
      tagsText,
      type,
      typeManuallyChosen,
      userId,
      visibleSuggestions,
      question,
      answer,
    ],
  );

  function openInEditor() {
    if (savingRef.current || pendingUploadsRef.current > 0) {
      return;
    }
    const prepared = prepareFastAddCapture({
      question,
      answer,
      type,
      types: availableTypes,
      preferences: getCapturePreferences(),
      allowAutoSwitch: !typeManuallyChosen,
      source: "save",
    });
    const effectiveType = prepared.type ?? type;
    if (!effectiveType) {
      onOpenEditor();
      return;
    }
    const tags = mergeFastAddTags(
      tagsText,
      visibleSuggestions.map((tag) => tag.name),
      removedSuggestions,
      includeSuggestions,
    );
    const seed: NoteEditorComposeSeed = {
      typeKey: effectiveType.key,
      deckId,
      fields: buildFastAddFields(
        effectiveType,
        prepared.question,
        prepared.answer,
      ),
      tags,
    };
    saveLastFastAddDeck(userId, deckId);
    clearFastAddDraft(userId);
    setQuestion("");
    setAnswer("");
    setTagsText("");
    setTagsTouched(false);
    setRemovedSuggestions(new Set());
    setMediaNotice(null);
    setCaptureNotice(null);
    setSelectionNotice(null);
    setTypeManuallyChosen(false);
    setError(null);
    onOpenEditor(seed);
  }

  function trapFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    const root = dialogRef.current;
    if (!root) {
      return;
    }
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (node) => node.getClientRects().length > 0 && node.tabIndex >= 0,
    );
    if (nodes.length === 0) {
      return;
    }
    const firstNode = nodes[0];
    const lastNode = nodes[nodes.length - 1];
    if (!firstNode || !lastNode) {
      return;
    }
    if (event.shiftKey && ownerDoc.activeElement === firstNode) {
      event.preventDefault();
      lastNode.focus({ preventScroll: true });
    } else if (!event.shiftKey && ownerDoc.activeElement === lastNode) {
      event.preventDefault();
      firstNode.focus({ preventScroll: true });
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (isCloseShortcutEvent(event)) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (isSaveShortcutEvent(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) {
        void save(false);
      }
      return;
    }
    const native = event.nativeEvent;
    const action = fastAddKeyAction({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      repeat: event.repeat,
      isComposing: native.isComposing,
      keyCode: native.keyCode,
      altGraph:
        typeof event.getModifierState === "function"
          ? event.getModifierState("AltGraph")
          : false,
    });
    if (action === "close") {
      event.preventDefault();
      close();
      return;
    }
    if (action === "save" || action === "save-close") {
      event.preventDefault();
      void save(action === "save-close");
      return;
    }
    if (
      event.key === "Enter" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !native.isComposing &&
      native.keyCode !== 229 &&
      event.target === tagsRef.current
    ) {
      event.preventDefault();
      void save(false);
      return;
    }
    if (event.key === "Tab") {
      trapFocus(event);
    }
  }

  function toggleSuggestion(name: string) {
    const key = name.toLowerCase();
    if (includeSuggestions) {
      setRemovedSuggestions((current) => new Set(current).add(key));
      return;
    }
    setTagsTouched(true);
    setTagsText((current) => {
      const typed = parseFastAddTags(current);
      if (typed.some((tag) => tag.toLowerCase() === key)) {
        return current;
      }
      return current.trim() ? `${current.replace(/,\s*$/, "")}, ${name}` : name;
    });
  }

  function onTagsKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (
      event.key === "Backspace" &&
      !event.currentTarget.value &&
      includeSuggestions &&
      visibleSuggestions.length > 0
    ) {
      const last = visibleSuggestions[visibleSuggestions.length - 1];
      if (!last) {
        return;
      }
      event.preventDefault();
      setRemovedSuggestions((current) =>
        new Set(current).add(last.name.toLowerCase()),
      );
    }
  }

  if (!open) {
    return null;
  }

  const showBlocker = loaded && !type;
  const loadFailed = loaded && loadError;

  return createPortal(
    <div
      ref={backdropRef}
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Add note"
        aria-busy={uploadingMedia > 0}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <h2 className={styles.title}>Add note</h2>
          <div className={styles.headerActions}>
            <HelpButton
              topic="fast-add"
              hint="Quick note fields, deck, tags, save keys, images, and the capture shortcuts."
              subject="Fast Add"
            />
            <button
              className={styles.close}
              type="button"
              aria-label="Close"
              onClick={close}
            >
              ×
            </button>
          </div>
        </header>

        {loadFailed ? (
          <div className={styles.notice}>
            <p>Could not load note types and decks.</p>
            <button
              className={styles.secondary}
              type="button"
              onClick={() => void loadReferenceData()}
            >
              Retry
            </button>
          </div>
        ) : showBlocker ? (
          <div className={styles.notice}>
            <p>
              Fast Add needs a basic or cloze note type whose extra fields are
              optional. Mark one in Note Types → Options, or use the full
              editor.
            </p>
            <div className={styles.noticeActions}>
              <button
                className={styles.secondary}
                type="button"
                onClick={() => onOpenEditor()}
              >
                Open Note Editor
              </button>
              <button className={styles.secondary} type="button" onClick={close}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              className={`${styles.field} ${isCloze ? styles.clozeField : ""}`}
            >
              {isCloze ? (
                <button
                  className={styles.clozeButton}
                  type="button"
                  aria-label="Insert cloze deletion"
                  title="Wrap the selection in {{cN::…}}"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={insertCloze}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M9 4C7.5 4 7 5 7 7v3.5L4.5 12 7 13.5V17c0 2 .5 3 2 3" />
                    <path d="M15 4c1.5 0 2 1 2 3v3.5l2.5 1.5-2.5 1.5V17c0 2-.5 3-2 3" />
                    <path d="M10 12h4" strokeDasharray="1 2" />
                  </svg>
                </button>
              ) : null}
              <textarea
                ref={questionRef}
                className={`${styles.input} ${isCloze ? styles.inputWithIcon : ""}`}
                rows={1}
                aria-label={questionLabel}
                placeholder={questionPlaceholder}
                value={question}
                {...mediaHandlers("question")}
                onChange={(event) => {
                  const next = event.target.value;
                  const composing = (event.nativeEvent as InputEvent).isComposing;
                  if (!composing) {
                    const result = prepareFastAddCapture({
                      question: next,
                      answer,
                      type,
                      types: availableTypes,
                      preferences: getCapturePreferences(),
                      allowAutoSwitch: !typeManuallyChosen,
                      source: "change",
                      cursor: event.target.selectionStart,
                    });
                    if (result.handled) {
                      applyCaptureResult(result, {
                        typeId: type?.note_type_id ?? null,
                        question: next,
                        answer,
                      });
                    } else {
                      setQuestion(next);
                      if (result.notice) {
                        setCaptureNotice({ kind: result.notice });
                      } else {
                        setCaptureNotice((current) =>
                          current?.kind === "auto-switch" ? current : null,
                        );
                      }
                    }
                  } else {
                    setQuestion(next);
                  }
                  if (error?.field === "question") {
                    setError(null);
                  }
                }}
              />
            </div>

            {second ? (
              <label className={styles.field}>
                <span className={styles.srOnly}>{answerLabel}</span>
                <textarea
                  ref={answerRef}
                  className={styles.input}
                  rows={1}
                  aria-label={answerLabel}
                  placeholder="Answer (optional)"
                  value={answer}
                  {...mediaHandlers("answer")}
                  onChange={(event) => {
                    setAnswer(event.target.value);
                    if (error?.field === "answer") {
                      setError(null);
                    }
                  }}
                />
              </label>
            ) : null}

            {selectionNotice !== null &&
            (selectionNotice.kind === "available" ||
              question.trim() ===
                selectionNotice.selection.text.trim()) ? (
              <p
                className={styles.selectionNotice}
                data-testid="selection-notice"
                role="status"
              >
                <span>
                  {selectionNotice.kind === "available"
                    ? "Selection ready"
                    : "From selection"}
                  {selectionNotice.selection.truncated ? " (shortened)" : ""}
                </span>
                {selectionNotice.kind === "available" ? (
                  <>
                    <button
                      className={styles.link}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={insertCapturedSelection}
                    >
                      Insert
                    </button>
                    <button
                      className={styles.link}
                      type="button"
                      onClick={() => setSelectionNotice(null)}
                    >
                      Dismiss
                    </button>
                  </>
                ) : (
                  <button
                    className={styles.link}
                    type="button"
                    onClick={clearCapturedSelection}
                  >
                    Clear
                  </button>
                )}
              </p>
            ) : null}

            <p
              className={styles.captureHint}
              data-testid="capture-tip"
            >
              Tip: <code>==answer|hint==</code> makes a cloze
              {second ? (
                <>
                  ; <code>question::answer</code> fills both fields
                </>
              ) : null}
              .
            </p>

            {uploadingMedia > 0 || mediaNotice ? (
              <p
                className={styles.suggestionHint}
                role="status"
                aria-live="polite"
              >
                {uploadingMedia > 0
                  ? `Uploading ${uploadingMedia} media file${
                      uploadingMedia === 1 ? "" : "s"
                    }… Save after it finishes.`
                  : mediaNotice}
              </p>
            ) : null}

            {captureNotice ? (
              <p
                className={styles.suggestionHint}
                role="status"
                aria-live="polite"
                data-testid="capture-notice"
              >
                {captureNoticeMessage(captureNotice)}
                {captureNotice.kind === "auto-switch" ? (
                  <button
                    className={styles.link}
                    type="button"
                    onClick={undoCaptureSwitch}
                  >
                    Undo
                  </button>
                ) : null}
                {captureNotice.kind === "manual-type" ? (
                  <button
                    className={styles.link}
                    type="button"
                    onClick={switchToCloze}
                  >
                    Switch to Cloze
                  </button>
                ) : null}
              </p>
            ) : null}

            <div className={styles.metaRow}>
              <label className={styles.metaField}>
                <span className={styles.label}>Deck</span>
                <select
                  ref={deckRef}
                  className={styles.select}
                  aria-label="Deck"
                  value={deckId}
                  disabled={!loaded || deckOptions.length === 0}
                  onChange={(event) => {
                    setDeckId(event.target.value);
                    if (error?.field === "deck") {
                      setError(null);
                    }
                  }}
                >
                  {deckOptions.length === 0 ? (
                    <option value="">{loaded ? "No decks" : "Loading…"}</option>
                  ) : null}
                  {deckOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.metaField}>
                <span className={styles.label}>Tags</span>
                <input
                  ref={tagsRef}
                  className={styles.inputLine}
                  aria-label="Tags"
                  placeholder="Tags, comma separated"
                  value={tagsText}
                  onChange={(event) => {
                    const value = event.target.value;
                    setTagsText(value);
                    setTagsTouched(value.trim().length > 0);
                    if (error?.field === "tags") {
                      setError(null);
                    }
                  }}
                  onKeyDown={onTagsKeyDown}
                />
              </label>
            </div>

            {suggestedDecks.length > 0 ? (
              <div className={styles.deckHint}>
                <span>Similar notes use</span>
                <span className={styles.deckOptions}>
                  {suggestedDecks.map(({ deck, label }) => (
                    <span key={deck.deck_id} className={styles.deckOption}>
                      <strong>{label}</strong>
                      <button
                        className={styles.link}
                        type="button"
                        tabIndex={-1}
                        onClick={() => setDeckId(deck.deck_id)}
                      >
                        Use
                      </button>
                    </span>
                  ))}
                </span>
              </div>
            ) : null}

            {visibleSuggestions.length > 0 ? (
              <div
                className={styles.suggestions}
                role="status"
                aria-live="polite"
              >
                <span className={styles.suggestLabel}>
                  {includeSuggestions
                    ? "Suggested tags (included)"
                    : "Suggested tags (click to add)"}
                </span>
                <span className={styles.chips}>
                  {visibleSuggestions.map((tag) => (
                    <button
                      key={tag.name}
                      className={
                        includeSuggestions ? styles.chip : styles.chipOptional
                      }
                      type="button"
                      aria-label={`${
                        includeSuggestions ? "Remove" : "Add"
                      } suggested tag ${tag.name}`}
                      onClick={() => toggleSuggestion(tag.name)}
                    >
                      {tag.name}
                      <span aria-hidden="true">
                        {includeSuggestions ? "×" : "+"}
                      </span>
                    </button>
                  ))}
                </span>
              </div>
            ) : null}

            {visibleSuggestions.length === 0 &&
            (suggestions.suppressed ||
              suggestions.unavailable ||
              suggestions.failed) ? (
              <p className={styles.suggestionHint}>
                {suggestions.unavailable
                  ? "Local search is unavailable."
                  : suggestions.suppressed
                    ? "Tag suggestions need a more complete search index."
                    : "Tag suggestions are unavailable right now."}
              </p>
            ) : null}

            {error ? (
              <p className={styles.error} role="alert">
                {error.message}
              </p>
            ) : null}

            <footer className={styles.footer}>
              {availableTypes.length > 1 ? (
                <label className={styles.typeChipBox} title="Quick note type">
                  <span className={styles.srOnly}>Note type</span>
                  <select
                    className={styles.typeChipSelect}
                    aria-label="Note type"
                    tabIndex={-1}
                    value={type?.note_type_id ?? ""}
                    onChange={(event) => selectType(event.target.value)}
                  >
                    {availableTypes.map((item) => (
                      <option key={item.note_type_id} value={item.note_type_id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <span className={styles.typeChipChevron} aria-hidden="true">
                    ▾
                  </span>
                </label>
              ) : (
                <span className={styles.typeChip} title="Quick note type">
                  {type?.name ?? ""}
                </span>
              )}
              <button
                className={styles.openEditorChip}
                type="button"
                data-testid="open-in-editor"
                title="Open this draft in the full note editor"
                aria-label="Open in the full note editor"
                tabIndex={-1}
                disabled={
                  busy ||
                  uploadingMedia > 0 ||
                  !type ||
                  !deckId ||
                  deckOptions.length === 0
                }
                onClick={openInEditor}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M14 4h6v6" />
                  <path d="M20 4 11 13" />
                  <path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
                </svg>
                Open in editor
              </button>
              <span className={styles.saved} role="status" aria-live="polite">
                {savedMessage}
              </span>
              <span className={styles.spacer} />
              <span className={styles.hint}>
                <kbd>Ctrl</kbd>+<kbd>Enter</kbd> save · <kbd>Esc</kbd> close
              </span>
              <button
                className={styles.save}
                type="button"
                disabled={
                  busy ||
                  uploadingMedia > 0 ||
                  !type ||
                  !deckId ||
                  deckOptions.length === 0
                }
                aria-keyshortcuts="Control+Enter Meta+Enter"
                title={
                  uploadingMedia > 0
                    ? "Wait for the media upload to finish."
                    : undefined
                }
                onClick={() => void save(false)}
              >
                {busy ? "Saving…" : "Save"}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>,
    portalTargetOf(container),
  );
});

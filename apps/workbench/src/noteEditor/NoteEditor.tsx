import type {
  DeckOut,
  NoteOut,
  NoteTypeOut,
  OptionInput,
  PriorityLabelOut,
  TagOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import { FieldsEditor, type FieldSaveChanges } from "../noteTypes/FieldsEditor";
import {
  clozeAnswer,
  clozeFieldNameOf,
  previewCards,
  renderPreview,
} from "../noteTypes/preview";
import { TemplatesEditor } from "../noteTypes/TemplatesEditor";
import { HelpButton } from "../shell/HelpButton";
import {
  PanelServicesProvider,
  useServices,
} from "../shell/PanelServicesContext";
import type { PanelInstance } from "../shell/types";
import {
  createDeckPath,
  deckPathLabel,
  parseDeckPath,
} from "../shell/deckPath";
import {
  ManageNoteTypesDialog,
  NoteTypePickerDialog,
} from "./NoteTypeDialogs";
import styles from "./NoteEditor.module.css";

type Mode = "new" | "edit";
type MenuId = "fields" | "cards" | "priority" | "retention" | "notes" | null;

interface OptionDraft {
  option_id?: string;
  text: string;
  is_correct: boolean;
}

const STATE_LABELS = ["New", "Learning", "Review", "Relearning"] as const;
const CLOZE_PATTERN = /\{\{c(\d+)::([\s\S]+?)\}\}/g;
const FIELD_TOKEN = /\{\{(\w+)\}\}/g;
const DEFAULT_PRIORITY_LABELS: PriorityLabelOut[] = [
  { priority: 1, label: "Very low" },
  { priority: 2, label: "Low" },
  { priority: 3, label: "Normal" },
  { priority: 4, label: "High" },
  { priority: 5, label: "Very high" },
];
const DEFAULT_RETENTION_OPTIONS = [0.8, 0.85, 0.9, 0.95, 0.97];

const PREVIEW_WIDTH_KEY = "fsrs-cards.notes.preview-width.v1";
const PREVIEW_SPLIT_KEY = "fsrs-cards.notes.preview-split.v1";
const DEFAULT_PREVIEW_SPLIT = 30;
const MIN_PREVIEW_SPLIT = 15;
const MAX_PREVIEW_SPLIT = 80;

function readPreviewSplit(): number {
  try {
    const raw = Number(localStorage.getItem(PREVIEW_SPLIT_KEY));
    if (Number.isFinite(raw) && raw >= MIN_PREVIEW_SPLIT && raw <= MAX_PREVIEW_SPLIT) {
      return raw;
    }
    return DEFAULT_PREVIEW_SPLIT;
  } catch {
    return DEFAULT_PREVIEW_SPLIT;
  }
}

function persistPreviewSplit(value: number): void {
  try {
    localStorage.setItem(
      PREVIEW_SPLIT_KEY,
      String(Math.round(Math.min(MAX_PREVIEW_SPLIT, Math.max(MIN_PREVIEW_SPLIT, value)))),
    );
  } catch {
    // Blocked storage must not break the editor.
  }
}
const PANE_MODE_KEY = "fsrs-cards.notes.pane-mode.v1";

type PaneMode = "split" | "editor";

function readPreviewWidth(): number {
  try {
    const raw = Number(localStorage.getItem(PREVIEW_WIDTH_KEY));
    return Number.isFinite(raw) && raw >= 20 && raw <= 70 ? raw : 42;
  } catch {
    return 42;
  }
}

function readPaneMode(): PaneMode {
  try {
    // Older profiles may hold "preview"; the two-state toggle treats it as split.
    return localStorage.getItem(PANE_MODE_KEY) === "editor" ? "editor" : "split";
  } catch {
    return "split";
  }
}

function persistPreviewWidth(width: number): void {
  try {
    localStorage.setItem(PREVIEW_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Blocked storage must not break the editor.
  }
}

function persistPaneMode(mode: PaneMode): void {
  try {
    localStorage.setItem(PANE_MODE_KEY, mode);
  } catch {
    // Blocked storage must not break the editor.
  }
}

function defaultOptions(): OptionDraft[] {
  return [
    { text: "", is_correct: true },
    { text: "", is_correct: false },
  ];
}

function previewText(note: NoteOut): string {
  if (note.fields.prompt !== undefined) {
    return note.fields.prompt || "(no prompt)";
  }
  if (note.fields.front !== undefined) {
    return note.fields.front || "(empty)";
  }
  const first = Object.values(note.fields).find((value) => value.trim());
  return first ? clozeAnswer(first) : "(empty)";
}

export interface NoteEditorProps {
  /** Set by the Notes panel; the editor renders the panel title and config. */
  instance?: PanelInstance;
  /** The note to open initially. Embedded editors pass the selected card's note. */
  noteId?: string | null;
  /** Renders for the card browser pane rather than as a dockview panel. */
  embedded?: boolean;
  /**
   * Where the Front/Back preview sits. The browser's right-hand dock stacks the
   * fields above the preview instead of placing it beside them.
   */
  previewPosition?: "side" | "bottom";
  /** Browser host may own the split/preview toggle instead of the editor. */
  paneMode?: PaneMode;
  onPaneModeToggle?: () => void;
  hidePaneToggle?: boolean;
  /** Browser host controls rendered in the editor's top action bar. */
  browserControls?: {
    open: boolean;
    dock: "bottom" | "right";
    onToggleOpen: () => void;
    onToggleDock: () => void;
    onHide: () => void;
  };
}

export function NoteEditor({
  instance,
  noteId,
  embedded = false,
  previewPosition = "side",
  paneMode: paneModeProp,
  onPaneModeToggle,
  hidePaneToggle = false,
  browserControls,
}: NoteEditorProps) {
  const stackedPreview = previewPosition === "bottom";
  const services = useServices();
  const { client, events } = services;
  // Panels are typed and may be docked more than once, so the form id used by
  // the Save button must be unique per instance.
  const formId = useId();
  // Ends an in-flight split/resize drag, so unmounting the panel mid-drag does
  // not leave window listeners behind.
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const initialDeckId =
    instance?.type === "notes" ? instance.config.deckId ?? "" : "";
  const initialNoteId =
    noteId ?? (instance?.type === "notes" ? instance.config.noteId ?? null : null);

  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [labels, setLabels] = useState<PriorityLabelOut[]>(DEFAULT_PRIORITY_LABELS);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [retentionOptions, setRetentionOptions] = useState<number[]>(DEFAULT_RETENTION_OPTIONS);
  const [mode, setMode] = useState<Mode>("new");
  const [selectedNote, setSelectedNote] = useState<NoteOut | null>(null);
  const [typeKey, setTypeKey] = useState("basic");
  const [deckId, setDeckId] = useState(initialDeckId);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<OptionDraft[]>(defaultOptions());
  const [tagsText, setTagsText] = useState("");
  const [priority, setPriority] = useState(3);
  const [retention, setRetention] = useState<number | null>(null);
  const [retentionMixed, setRetentionMixed] = useState(false);
  const [retentionTouched, setRetentionTouched] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewWidth, setPreviewWidth] = useState(readPreviewWidth);
  const [paneModeState, setPaneModeState] = useState<PaneMode>(readPaneMode);
  const paneMode = paneModeProp ?? paneModeState;
  const [resizing, setResizing] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [clozeOrdinal, setClozeOrdinal] = useState(1);
  const [fieldsDialog, setFieldsDialog] = useState(false);
  const [cardsDialog, setCardsDialog] = useState(false);
  const [cardsOffset, setCardsOffset] = useState({ x: 0, y: 0 });
  const cardsDragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const cardsPopupRef = useRef<{ window: Window; root: Root } | null>(null);
  const [fieldsOffset, setFieldsOffset] = useState({ x: 0, y: 0 });
  const fieldsDragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const fieldsPopupRef = useRef<{ window: Window; root: Root } | null>(null);
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [collapsedFields, setCollapsedFields] = useState<Record<string, boolean>>({});
  const [previewSplit, setPreviewSplit] = useState(readPreviewSplit);
  const [splitting, setSplitting] = useState(false);
  const previewStackRef = useRef<HTMLDivElement | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRevealed, setPreviewRevealed] = useState(false);
  const [previewSelected, setPreviewSelected] = useState<number | null>(null);
  const [pendingTypeChange, setPendingTypeChange] = useState<string | null>(null);
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerNotes, setPickerNotes] = useState<NoteOut[]>([]);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [newDeckError, setNewDeckError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fieldRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const selectedType = useMemo(
    () => noteTypes.find((noteType) => noteType.key === typeKey),
    [noteTypes, typeKey],
  );
  const isClozeType = selectedType?.kind === "cloze";
  const supportsOptions = selectedType?.kind === "multiple_choice";
  const cards = useMemo(() => previewCards(selectedType, fields), [fields, selectedType]);
  const activeCard = cards[Math.min(previewIndex, Math.max(0, cards.length - 1))];
  const preview = useMemo(
    () => renderPreview(selectedType, activeCard, fields, options),
    [activeCard, fields, options, selectedType],
  );
  const focusedFieldDef = selectedType?.fields.find(
    (field) => field.name === focusedField,
  );
  const selectedFont = focusedFieldDef?.font_name ?? "Segoe UI";
  const selectedFontSize = focusedFieldDef?.font_size ?? 13;
  const priorityLabel =
    labels.find((label) => label.priority === priority)?.label ?? String(priority);

  const refreshReferenceData = useCallback(async () => {
    const [types, deckList, labelList, tagList, settings] = await Promise.all([
      client.listNoteTypes(),
      client.listDecks(),
      client.listPriorityLabels(),
      client.listTags(),
      client.getSettings(),
    ]);
    setNoteTypes(types);
    setDecks(deckList);
    setLabels(labelList.length ? labelList : DEFAULT_PRIORITY_LABELS);
    setTags(tagList);
    setRetentionOptions(
      settings.retention_options.length
        ? settings.retention_options
        : DEFAULT_RETENTION_OPTIONS,
    );
    return { types, deckList };
  }, [client]);

  const beginNew = useCallback(
    (
      typeList: NoteTypeOut[],
      deckList: DeckOut[],
      nextTypeKey?: string,
      nextDeckId?: string,
    ) => {
      const type =
        typeList.find((candidate) => candidate.key === nextTypeKey) ?? typeList[0];
      const key = type?.key ?? "basic";
      const empty: Record<string, string> = {};
      for (const field of type?.fields ?? []) {
        empty[field.name] = "";
      }
      const preferredDeck =
        nextDeckId && deckList.some((deck) => deck.deck_id === nextDeckId)
          ? nextDeckId
          : "";
      setMode("new");
      setSelectedNote(null);
      setTypeKey(key);
      setDeckId(preferredDeck);
      setFields(empty);
      setOptions(type?.kind === "multiple_choice" ? defaultOptions() : []);
      setTagsText("");
      setPriority(3);
      setRetention(null);
      setRetentionMixed(false);
      setRetentionTouched(false);
      setPreviewIndex(0);
      setFocusedField(null);
      setConfirmDelete(false);
      setError(null);
      setNewDeckName("");
    },
    [],
  );

  const startEdit = useCallback((note: NoteOut) => {
    setMode("edit");
    setSelectedNote(note);
    setTypeKey(note.note_type);
    setDeckId(note.deck_id);
    setFields({ ...note.fields });
    setOptions(
      note.options.map((option) => ({
        option_id: option.option_id,
        text: option.text,
        is_correct: option.is_correct,
      })),
    );
    setTagsText(note.tags.join(", "));
    setPriority(note.cards[0]?.priority ?? 3);
    setRetention(note.retention_override);
    setRetentionMixed(note.retention_mixed);
    setRetentionTouched(false);
    setPreviewIndex(0);
    setFocusedField(null);
    setConfirmDelete(false);
    setError(null);
  }, []);

  const loadNote = useCallback(
    (noteId: string) => {
      void client
        .getNote(noteId)
        .then((note) => {
          startEdit(note);
        })
        .catch((caught: unknown) => {
          setError(
            caught instanceof Error ? caught.message : "Could not open the note.",
          );
        });
    },
    [client, startEdit],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { types, deckList } = await refreshReferenceData();
        if (!active) {
          return;
        }
        if (initialNoteId) {
          loadNote(initialNoteId);
        } else {
          beginNew(types, deckList, undefined, initialDeckId);
        }
        setReady(true);
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Could not load the library.");
          setReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [beginNew, initialDeckId, initialNoteId, loadNote, refreshReferenceData]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void refreshReferenceData().catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Could not refresh the library.",
          );
        }
      });
    };
    const offLibrary = events.on("library.changed", refresh);
    const offDecks = events.on("decks.changed", refresh);
    const offSettings = events.on("settings.changed", refresh);
    const offEdit = events.on("note.edit", ({ noteId }) => loadNote(noteId));
    return () => {
      active = false;
      offLibrary();
      offDecks();
      offSettings();
      offEdit();
    };
  }, [events, loadNote, refreshReferenceData]);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      // The ⋯ menus own their own dismissal; a dialog opened from one (Open
      // note…) must not be torn down by the click that lands inside it.
      if (
        !target?.closest(`.${styles.chipWrap}`) &&
        !target?.closest(`.${styles.dialogBackdrop}`)
      ) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    // A note type can disappear while the manager is open (deleted or hidden).
    if (ready && noteTypes.length > 0 && !selectedType) {
      beginNew(noteTypes, decks, undefined, deckId);
    }
  }, [beginNew, deckId, decks, noteTypes, ready, selectedType]);

  function changeType(nextKey: string) {
    setTypeKey(nextKey);
    const type = noteTypes.find((candidate) => candidate.key === nextKey);
    const empty: Record<string, string> = {};
    for (const field of type?.fields ?? []) {
      empty[field.name] = "";
    }
    setFields(empty);
    setOptions(type?.kind === "multiple_choice" ? defaultOptions() : []);
    setPreviewIndex(0);
  }

  function updateOption(index: number, patch: Partial<OptionDraft>) {
    setOptions((current) =>
      current.map((option, position) =>
        position === index ? { ...option, ...patch } : option,
      ),
    );
  }

  async function save() {
    if (!selectedType || !deckId) {
      setError("Choose a deck before saving.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payloadOptions: OptionInput[] = options.map((option) => ({
        text: option.text,
        is_correct: option.is_correct,
        ...(option.option_id ? { option_id: option.option_id } : {}),
      }));
      const cleanTags = tagsText
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (mode === "new") {
        const created = await client.createNote({
          note_type: typeKey,
          deck_id: deckId,
          fields,
          options: supportsOptions ? payloadOptions : [],
          tags: cleanTags,
          priority,
          retention_override: retention,
        });
        setSelectedNote(created);
        setMode("edit");
        setRetention(created.retention_override);
        setRetentionMixed(created.retention_mixed);
        setRetentionTouched(false);
        events.emit("note.saved", { noteId: created.note_id });
      } else if (selectedNote) {
        const updated = await client.updateNote(selectedNote.note_id, {
          fields,
          ...(supportsOptions ? { options: payloadOptions } : {}),
          tags: cleanTags,
          priority,
          ...(retentionTouched ? { retention_override: retention } : {}),
        });
        setSelectedNote(updated);
        setRetention(updated.retention_override);
        setRetentionMixed(updated.retention_mixed);
        setRetentionTouched(false);
        events.emit("note.saved", { noteId: updated.note_id });
      }
      await refreshReferenceData();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the note.");
    } finally {
      setBusy(false);
    }
  }

  async function removeNote() {
    if (!selectedNote) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.deleteNote(selectedNote.note_id);
      const deletedId = selectedNote.note_id;
      events.emit("note.deleted", { noteId: deletedId });
      events.emit("cards.changed", {});
      await refreshReferenceData().then(({ types, deckList }) => {
        beginNew(types, deckList, undefined, deckId);
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the note.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCard(cardDefinitionId: string) {
    setBusy(true);
    setError(null);
    try {
      await client.deleteCardDefinition(cardDefinitionId);
      if (selectedNote) {
        setSelectedNote(await client.getNote(selectedNote.note_id));
      }
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the card.");
    } finally {
      setBusy(false);
    }
  }

  async function createDeck() {
    const parts = parseDeckPath(newDeckName);
    const presetId = decks[0]?.preset_id;
    if (!presetId) {
      return;
    }
    if (parts === null) {
      if (newDeckName.trim() !== "") {
        setNewDeckError("Deck paths cannot contain empty segments. Use Name::Subdeck.");
      }
      return;
    }
    setBusy(true);
    setNewDeckError(null);
    try {
      const { deckId: finalDeckId } = await createDeckPath(
        client,
        parts,
        presetId,
        decks,
      );
      setNewDeckName("");
      await refreshReferenceData();
      setDeckId(finalDeckId);
      setNewDeckOpen(false);
      events.emit("decks.changed", {});
    } catch (caught) {
      setNewDeckError(
        caught instanceof Error ? caught.message : "Could not create the deck.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function openNotePicker() {
    if (openMenu === "notes") {
      setOpenMenu(null);
      return;
    }
    setOpenMenu("notes");
    setPickerQuery("");
    setPickerBusy(true);
    try {
      const page = await client.listNotes({ limit: 100 });
      setPickerNotes(page.items);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load notes.");
    } finally {
      setPickerBusy(false);
    }
  }

  function openFieldsDialog() {
    setOpenMenu(null);
    setFieldsOffset({ x: 0, y: 0 });
    setFieldsDialog(true);
  }

  async function handleNoteTypeSaved(updated: NoteTypeOut) {
    setFieldsDialog(false);
    setCardsDialog(false);
    await refreshReferenceData();
    setTypeKey(updated.key);
    if (mode === "edit" && selectedNote) {
      setSelectedNote(await client.getNote(selectedNote.note_id));
    }
  }

  function requestTypeChange(nextKey: string) {
    if (!selectedNote || nextKey === selectedNote.note_type) {
      return;
    }
    const target = noteTypes.find((type) => type.key === nextKey);
    if (!target) {
      return;
    }
    // Fields map by name, so any non-empty value whose name the target lacks is
    // dropped — whatever the field counts are.
    const sourceFields = selectedType?.fields ?? [];
    const targetNames = new Set(target.fields.map((field) => field.name));
    const dropped = sourceFields.filter(
      (field) =>
        (fields[field.name] ?? "").trim() !== "" && !targetNames.has(field.name),
    );
    if (target.fields.length !== sourceFields.length || dropped.length > 0) {
      setPendingTypeChange(nextKey);
      return;
    }
    void convertNoteType(nextKey);
  }

  async function confirmTypeChange() {
    const key = pendingTypeChange;
    setPendingTypeChange(null);
    if (key) {
      await convertNoteType(key);
    }
  }

  async function convertNoteType(nextKey: string) {
    if (!selectedNote || busy) {
      return;
    }
    if (nextKey === selectedNote.note_type) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateNote(selectedNote.note_id, {
        note_type: nextKey,
      });
      await refreshReferenceData();
      startEdit(updated);
      events.emit("cards.changed", {});
      events.emit("note.saved", { noteId: updated.note_id });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not change the note type.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleFieldsSaved(
    updated: NoteTypeOut,
    changes: FieldSaveChanges,
  ) {
    setFields((current) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(current)) {
        if (changes.removed.includes(key)) {
          continue;
        }
        next[changes.renamed[key] ?? key] = value;
      }
      for (const field of updated.fields) {
        if (!(field.name in next)) {
          next[field.name] = "";
        }
      }
      return next;
    });
    await handleNoteTypeSaved(updated);
  }

  function openCardsDialog() {
    setOpenMenu(null);
    setCardsOffset({ x: 0, y: 0 });
    setCardsDialog(true);
  }

  function beginCardsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    // Keep the header buttons (help, close) clickable.
    if ((event.target as Element).closest("button")) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    cardsDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: cardsOffset.x,
      originY: cardsOffset.y,
    };
  }

  function moveCardsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = cardsDragRef.current;
    if (!drag) {
      return;
    }
    setCardsOffset({
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    });
  }

  function endCardsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!cardsDragRef.current) {
      return;
    }
    cardsDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function beginFieldsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    if ((event.target as Element).closest("button")) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    fieldsDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: fieldsOffset.x,
      originY: fieldsOffset.y,
    };
  }

  function moveFieldsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = fieldsDragRef.current;
    if (!drag) {
      return;
    }
    setFieldsOffset({
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    });
  }

  function endFieldsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!fieldsDragRef.current) {
      return;
    }
    fieldsDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  /** Opens the Fields editor in its own same-origin window. */
  function detachFieldsWindow() {
    if (!selectedType) {
      return;
    }
    const existing = fieldsPopupRef.current;
    if (existing && !existing.window.closed) {
      existing.window.focus();
      return;
    }
    const popup = window.open("", "fsrs-note-fields", "width=900,height=640");
    if (!popup) {
      events.emit("status.hint", {
        text: "The browser blocked the detached window. Allow popups for this app.",
      });
      return;
    }
    const doc = popup.document;
    doc.title = `Fields for ${selectedType.name}`;
    const theme = document.documentElement.dataset.theme;
    if (theme) {
      doc.documentElement.dataset.theme = theme;
    }
    doc.documentElement.classList.add("popout-window");
    for (const node of Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    )) {
      doc.head.appendChild(node.cloneNode(true));
    }
    doc.body.style.margin = "0";
    const mount = doc.createElement("div");
    doc.body.appendChild(mount);
    const root = createRoot(mount);
    const close = () => popup.close();
    const noteType = selectedType;
    root.render(
      <PanelServicesProvider services={services}>
        <div className={styles.detachedShell}>
          <header className={styles.detachedHeader}>
            <h2>Fields for {noteType.name}</h2>
            <div className={styles.detachedActions}>
              <HelpButton
                topic="note-types"
                hint="Fields are the note's content slots; saving a built-in type copies it into your profile first."
                subject="note-type fields"
              />
              <button
                className={styles.dialogClose}
                type="button"
                aria-label="Close detached fields window"
                onClick={close}
              >
                ×
              </button>
            </div>
          </header>
          <div className={styles.detachedBody}>
            <FieldsEditor
              noteType={noteType}
              onSaved={handleFieldsSaved}
              onClose={close}
            />
          </div>
        </div>
      </PanelServicesProvider>,
    );
    fieldsPopupRef.current = { window: popup, root };
    popup.addEventListener("beforeunload", () => {
      fieldsPopupRef.current = null;
      try {
        root.unmount();
      } catch {
        // The popup document is already gone.
      }
    });
  }

  /** Opens the Cards editor in its own same-origin window (ADR 0040 follow-up). */
  function detachCardsWindow() {
    if (!selectedType) {
      return;
    }
    const existing = cardsPopupRef.current;
    if (existing && !existing.window.closed) {
      existing.window.focus();
      return;
    }
    const popup = window.open("", "fsrs-card-types", "width=1000,height=720");
    if (!popup) {
      events.emit("status.hint", {
        text: "The browser blocked the detached window. Allow popups for this app.",
      });
      return;
    }
    const doc = popup.document;
    doc.title = `Card types for ${selectedType.name}`;
    const theme = document.documentElement.dataset.theme;
    if (theme) {
      doc.documentElement.dataset.theme = theme;
    }
    doc.documentElement.classList.add("popout-window");
    for (const node of Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    )) {
      doc.head.appendChild(node.cloneNode(true));
    }
    doc.body.style.margin = "0";
    const mount = doc.createElement("div");
    doc.body.appendChild(mount);
    const root = createRoot(mount);
    const close = () => popup.close();
    const noteType = selectedType;
    root.render(
      <PanelServicesProvider services={services}>
        <div className={styles.detachedShell}>
          <header className={styles.detachedHeader}>
            <h2>Card types for {noteType.name}</h2>
            <div className={styles.detachedActions}>
              <HelpButton
                topic="card-types"
                hint="Each template creates one card type; saving updates every note of this type."
                subject="card types"
              />
              <button
                className={styles.dialogClose}
                type="button"
                aria-label="Close detached card types window"
                onClick={close}
              >
                ×
              </button>
            </div>
          </header>
          <div className={styles.detachedBody}>
            <TemplatesEditor
              noteType={noteType}
              sampleFields={fields}
              onSaved={handleNoteTypeSaved}
              onClose={close}
            />
          </div>
        </div>
      </PanelServicesProvider>,
    );
    cardsPopupRef.current = { window: popup, root };
    popup.addEventListener("beforeunload", () => {
      cardsPopupRef.current = null;
      try {
        root.unmount();
      } catch {
        // The popup document is already gone.
      }
    });
    setCardsDialog(false);
  }

  function resizeTextarea(element: HTMLTextAreaElement | null) {
    if (!element) {
      return;
    }
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }

  function clearField(name: string) {
    setFields((current) => ({ ...current, [name]: "" }));
    requestAnimationFrame(() => {
      const element = fieldRefs.current[name];
      if (element) {
        resizeTextarea(element);
        element.focus();
      }
    });
  }

  function toggleField(name: string) {
    setCollapsedFields((current) => ({
      ...current,
      [name]: !current[name],
    }));
  }

  function insertIntoFocused(text: string) {
    const name = focusedField;
    if (!name) {
      return;
    }
    const element = fieldRefs.current[name];
    const value = fields[name] ?? "";
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${text}${value.slice(end)}`;
    setFields((current) => ({ ...current, [name]: next }));
    window.requestAnimationFrame(() => {
      const target = fieldRefs.current[name];
      if (!target) {
        return;
      }
      target.focus();
      const caret = start + text.length;
      target.setSelectionRange(caret, caret);
    });
  }

  function applyLineTransform(transform: (lines: string[]) => string[]) {
    const name = focusedField;
    if (!name) {
      return;
    }
    const element = fieldRefs.current[name];
    const value = fields[name] ?? "";
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const blockStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const blockEnd = value.indexOf("\n", end);
    const stop = blockEnd === -1 ? value.length : blockEnd;
    const block = value.slice(blockStart, stop);
    const nextBlock = transform(block.split("\n")).join("\n");
    const next = `${value.slice(0, blockStart)}${nextBlock}${value.slice(stop)}`;
    setFields((current) => ({ ...current, [name]: next }));
    window.requestAnimationFrame(() => {
      fieldRefs.current[name]?.focus();
    });
  }

  function prefixLines(makePrefix: (index: number) => string) {
    applyLineTransform((lines) =>
      lines.map((line, index) => `${makePrefix(index)}${line}`),
    );
  }

  function indentLines(spaces: number) {
    applyLineTransform((lines) =>
      lines.map((line) =>
        spaces > 0
          ? `${"  ".repeat(spaces)}${line}`
          : line.replace(/^ {0,2}/, ""),
      ),
    );
  }

  function insertTrademark() {
    insertIntoFocused("™");
  }

  function beginWindowDrag(
    onMove: (event: PointerEvent) => void,
    onEnd: () => void,
  ) {
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      dragCleanupRef.current = null;
      onEnd();
    };
    dragCleanupRef.current = end;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  function startPreviewSplitDrag(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const stack = previewStackRef.current;
    if (!stack) {
      return;
    }
    const rect = stack.getBoundingClientRect();
    let latest = previewSplit;
    setSplitting(true);
    beginWindowDrag(
      (moveEvent) => {
        const percent = ((moveEvent.clientY - rect.top) / rect.height) * 100;
        latest = Math.min(MAX_PREVIEW_SPLIT, Math.max(MIN_PREVIEW_SPLIT, percent));
        setPreviewSplit(latest);
      },
      () => {
        persistPreviewSplit(latest);
        setSplitting(false);
      },
    );
  }

  function adjustPreviewSplit(delta: number) {
    setPreviewSplit((current) => {
      const next = Math.min(
        MAX_PREVIEW_SPLIT,
        Math.max(MIN_PREVIEW_SPLIT, current + delta),
      );
      persistPreviewSplit(next);
      return next;
    });
  }

  function wrapCloze() {
    const name = focusedField ?? selectedType?.fields[0]?.name;
    if (!name) {
      return;
    }
    const element = fieldRefs.current[name];
    const value = fields[name] ?? "";
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const inner = selected || "text";
    const marker = `{{c${clozeOrdinal}::${inner}}}`;
    const next = `${value.slice(0, start)}${marker}${value.slice(end)}`;
    setFields((current) => ({ ...current, [name]: next }));
    const innerStart = start + 5 + String(clozeOrdinal).length;
    window.requestAnimationFrame(() => {
      const target = fieldRefs.current[name];
      if (!target) {
        return;
      }
      target.focus();
      if (selected) {
        const caret = innerStart + inner.length;
        target.setSelectionRange(caret, caret);
      } else {
        target.setSelectionRange(innerStart, innerStart + inner.length);
      }
    });
  }

  function startPreviewResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const body = bodyRef.current;
    if (!body) {
      return;
    }
    const rect = body.getBoundingClientRect();
    let latest = previewWidth;
    setResizing(true);
    beginWindowDrag(
      (moveEvent) => {
        const percent = stackedPreview
          ? ((rect.bottom - moveEvent.clientY) / rect.height) * 100
          : ((moveEvent.clientX - rect.left) / rect.width) * 100;
        latest = Math.min(70, Math.max(20, percent));
        setPreviewWidth(latest);
      },
      () => {
        persistPreviewWidth(latest);
        setResizing(false);
      },
    );
  }

  function resizeWithKeyboard(delta: number) {
    const next = Math.min(70, Math.max(20, previewWidth + delta));
    setPreviewWidth(next);
    persistPreviewWidth(next);
  }

  function togglePaneMode() {
    if (onPaneModeToggle) {
      onPaneModeToggle();
      return;
    }
    setPaneModeState((current) => {
      const next: PaneMode = current === "split" ? "editor" : "split";
      persistPaneMode(next);
      return next;
    });
  }

  useEffect(() => {
    for (const element of Object.values(fieldRefs.current)) {
      resizeTextarea(element);
    }
  }, [fields, selectedType, collapsedFields]);

  const pickerResults = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    if (!query) {
      return pickerNotes;
    }
    return pickerNotes.filter((note) => {
      const haystack = `${previewText(note)} ${note.note_type} ${note.tags.join(" ")}`;
      return haystack.toLowerCase().includes(query);
    });
  }, [pickerNotes, pickerQuery]);

  const clozeFieldName = useMemo(
    () => clozeFieldNameOf(selectedType),
    [selectedType],
  );

  return (
    <section
      className={embedded ? `${styles.panel} ${styles.embeddedPanel}` : styles.panel}
      data-testid={embedded ? "browser-edit-card" : "notes-panel"}
      aria-label={instance?.title ?? "Card editor"}
    >
      {!ready ? (
        <p className={styles.loading}>Loading notes…</p>
      ) : (
        <>
      {/* The bar spans the whole work area, preview and editor alike, and stays
          put when the swap icon collapses the preview. */}
      <header
        className={
          embedded ? `${styles.topbar} ${styles.topbarInline}` : styles.topbar
        }
      >
        <div className={styles.topFields}>
        <div className={styles.topField}>
          <span>{embedded ? "Note" : "Note type"}</span>
          <div className={styles.controlRow}>
            <button
              className={styles.typeButton}
              type="button"
              aria-label="Note type"
              aria-haspopup="dialog"
              aria-expanded={typePickerOpen}
              disabled={busy}
              title={
                mode === "edit"
                  ? "Change the note type; fields with the same name keep their values."
                  : "Choose the note type"
              }
              onClick={() => setTypePickerOpen(true)}
            >
              <span className={styles.typeButtonValue}>
                {selectedType?.name ?? "Choose…"}
              </span>
              <span className={styles.chipCaret} aria-hidden="true">▾</span>
            </button>
            <button
              className={styles.moreButton}
              type="button"
              aria-label="Field options"
              title="Fields…"
              onClick={openFieldsDialog}
            >
              ⋯
            </button>
          </div>
        </div>
        <div className={styles.topField}>
          <span>{embedded ? "Card" : "Card type"}</span>
          <div className={styles.controlRow}>
            <select
              aria-label="Card type"
              value={Math.min(previewIndex, Math.max(0, cards.length - 1))}
              onChange={(event) => {
                setPreviewIndex(Number(event.target.value));
                setPreviewRevealed(false);
                setPreviewSelected(null);
              }}
              disabled={cards.length === 0}
            >
              {cards.length === 0 ? (
                <option value={0}>No cards yet</option>
              ) : (
                cards.map((card, index) => (
                  <option key={card.key} value={index}>
                    {card.label}
                  </option>
                ))
              )}
            </select>
            <button
              className={styles.moreButton}
              type="button"
              aria-label="Card type options"
              title="Card types…"
              onClick={openCardsDialog}
            >
              ⋯
            </button>
          </div>
        </div>
        <div className={styles.topField}>
          <span>Deck</span>
          <div className={styles.controlRow}>
            <select
              aria-label="Note deck"
              value={deckId}
              onChange={(event) => setDeckId(event.target.value)}
            >
              <option value="">{embedded ? "Choose…" : "Choose a deck…"}</option>
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
            <button
              className={styles.newDeckButton}
              type="button"
              aria-label="New deck"
              title="New deck"
              onClick={() => setNewDeckOpen(true)}
            >
              New
            </button>
          </div>
        </div>

        </div>

        <div className={styles.topActions}>
          <span className={styles.topDivider} aria-hidden="true" />
          {hidePaneToggle ? null : (
          <button
            className={styles.ghost}
            type="button"
            aria-label="Toggle preview pane"
            title={paneMode === "split" ? "Hide preview pane" : "Show preview pane"}
            data-pane-mode={paneMode}
            onClick={togglePaneMode}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <rect
                x="1.5"
                y="2.5"
                width="13"
                height="11"
                rx="1.5"
                fill="none"
                stroke="currentColor"
              />
              {paneMode === "editor" ? (
                <rect x="2.5" y="3.5" width="11" height="9" fill="currentColor" opacity="0.35" />
              ) : (
                <line x1="6.5" y1="2.5" x2="6.5" y2="13.5" stroke="currentColor" />
              )}
            </svg>
          </button>
          )}
          {browserControls ? (
            <>
              <button
                className={styles.ghost}
                type="button"
                aria-label="Toggle preview pane"
                aria-pressed={paneMode === "editor"}
                title={
                  paneMode === "split" ? "Hide preview pane" : "Show preview pane"
                }
                onClick={togglePaneMode}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                  <rect
                    x="1.5"
                    y="2.5"
                    width="13"
                    height="11"
                    rx="1.5"
                    fill="none"
                    stroke="currentColor"
                  />
                  {paneMode === "editor" ? (
                    <rect
                      x="2.5"
                      y="3.5"
                      width="11"
                      height="9"
                      fill="currentColor"
                      opacity="0.35"
                    />
                  ) : (
                    <line
                      x1="6.5"
                      y1="2.5"
                      x2="6.5"
                      y2="13.5"
                      stroke="currentColor"
                    />
                  )}
                </svg>
              </button>
              <button
                className={styles.ghost}
                type="button"
                aria-pressed={browserControls.open}
                onClick={browserControls.onToggleOpen}
              >
                Editor
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={browserControls.onToggleDock}
              >
                {browserControls.dock === "bottom" ? "Dock right" : "Dock bottom"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                aria-label="Hide card editor"
                onClick={browserControls.onHide}
              >
                Hide
              </button>
            </>
          ) : null}
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div
        className={stackedPreview ? styles.bodyStacked : styles.body}
        ref={bodyRef}
      >
        {paneMode !== "editor" ? (
          <>
        <aside
          className={styles.previewPane}
          aria-label="Note preview"
          style={paneMode === "split" ? { flexBasis: `${previewWidth}%` } : undefined}
        >
          {activeCard ? (
            <article className={styles.previewCard}>
              <div className={styles.previewStack} ref={previewStackRef}>
                <section
                  className={styles.previewFrontBlock}
                  style={{
                    flex: `0 0 ${previewSplit}%`,
                    maxHeight: `calc(100% - 24px)`,
                  }}
                >
                  <div className={styles.previewBlockHeader}>
                    <h3 className={styles.previewBlockTitle}>Front of the Card</h3>
                    {preview.question ? null : (
                      <span className={styles.previewEmptyFlag}>Empty</span>
                    )}
                  </div>
                  {preview.question ? (
                    <p className={styles.previewQuestion}>{preview.question}</p>
                  ) : null}
                  {preview.options.length ? (
                    <ul className={styles.previewOptions}>
                      {preview.options.map((option, index) => (
                        <li
                          key={`${option}-${index}`}
                          className={styles.previewOption}
                        >
                          {option}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
                <div
                  className={styles.previewSplitHandle}
                  role="separator"
                  aria-label="Resize front and back preview"
                  aria-orientation="horizontal"
                  aria-valuenow={Math.round(previewSplit)}
                  aria-valuemin={MIN_PREVIEW_SPLIT}
                  aria-valuemax={MAX_PREVIEW_SPLIT}
                  tabIndex={0}
                  data-active={splitting ? "true" : "false"}
                  onPointerDown={startPreviewSplitDrag}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      adjustPreviewSplit(-2);
                    } else if (event.key === "ArrowDown") {
                      event.preventDefault();
                      adjustPreviewSplit(2);
                    }
                  }}
                />
                <section className={styles.previewBackBlock}>
                  <div className={styles.previewBlockHeader}>
                    <h3 className={styles.previewBlockTitle}>Back of the Card</h3>
                    {preview.answer ? null : (
                      <span className={styles.previewEmptyFlag}>Empty</span>
                    )}
                  </div>
                  {preview.answer ? (
                    <p className={styles.previewAnswerText}>{preview.answer}</p>
                  ) : null}
                  {preview.options.length ? (
                    <p className={styles.previewCorrect}>
                      Correct: {preview.correct.join(" / ") || "—"}
                    </p>
                  ) : null}
                </section>
              </div>
            </article>
          ) : (
            <div className={styles.previewEmpty}>
              <p>No cards yet.</p>
              {isClozeType ? (
                <p>Add a cloze deletion with the Cloze button to generate a card.</p>
              ) : null}
            </div>
          )}
          {tagsText.trim() ? (
            <p className={styles.previewTags}>
              {tagsText
                .split(",")
                .map((tag) => tag.trim())
                .filter(Boolean)
                .map((tag) => `#${tag}`)
                .join(" ")}
            </p>
          ) : null}
        </aside>
        {paneMode === "split" ? (
          <div
            className={
              stackedPreview
                ? styles.resizeHandleHorizontal
                : styles.resizeHandle
            }
            role="separator"
            aria-label="Resize preview"
            aria-orientation={stackedPreview ? "horizontal" : "vertical"}
            aria-valuenow={Math.round(previewWidth)}
            aria-valuemin={20}
            aria-valuemax={70}
            tabIndex={0}
            data-active={resizing ? "true" : "false"}
            onPointerDown={startPreviewResize}
            onKeyDown={(event) => {
              if (stackedPreview) {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  resizeWithKeyboard(2);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  resizeWithKeyboard(-2);
                }
                return;
              }
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                resizeWithKeyboard(-2);
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                resizeWithKeyboard(2);
              }
            }}
          />
        ) : null}
          </>
        ) : null}

        <div className={styles.editor}>
          <div
            className={
              embedded
                ? `${styles.toolsHost} ${styles.toolsCollapse}`
                : styles.toolsHost
            }
          >
          {embedded ? (
            <div className={styles.toolsGrip} aria-hidden="true" />
          ) : null}
          <div className={styles.editorToolbar}>
            <div className={styles.formatRow} role="toolbar" aria-label="Card editing">
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Type settings"
                title="Manage note types"
                onClick={() => setManageTypesOpen(true)}
              >
                ⚙
              </button>
              <span className={styles.toolDivider} aria-hidden="true" />
              <select
                className={styles.fontSelect}
                aria-label="Editing font"
                value={focusedField ? selectedFont : "Segoe UI"}
                disabled
                title="The note type's editing font is set in the Fields… menu and applies to every field."
              >
                {["Segoe UI", "Arial", "Consolas", "Times New Roman", "Georgia"].map(
                  (font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ),
                )}
              </select>
              <input
                className={styles.fontSize}
                aria-label="Editing font size"
                type="number"
                value={focusedField ? selectedFontSize : 13}
                disabled
                title="The note type's editing font size is set in the Fields… menu and applies to every field."
              />
              <span className={styles.toolDivider} aria-hidden="true" />
              {(
                [
                  ["B", "Bold"],
                  ["I", "Italic"],
                  ["U", "Underline"],
                  ["S", "Strikethrough"],
                ] as const
              ).map(([glyph, label]) => (
                <button
                  key={label}
                  className={styles.iconButton}
                  type="button"
                  aria-label={label}
                  title={`${label}: rich text is not enabled yet; fields are plain text.`}
                  disabled
                >
                  {glyph}
                </button>
              ))}
            </div>
            <div className={styles.formatRow} role="toolbar" aria-label="Paragraph and insert">
              {(
                [
                  ["⇤", "Align left"],
                  ["↔", "Align center"],
                  ["⇥", "Align right"],
                  ["≡", "Justify"],
                ] as const
              ).map(([glyph, label]) => (
                <button
                  key={label}
                  className={styles.iconButton}
                  type="button"
                  aria-label={label}
                  title={`${label}: rich text is not enabled yet; fields are plain text.`}
                  disabled
                >
                  {glyph}
                </button>
              ))}
              <span className={styles.toolDivider} aria-hidden="true" />
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Insert image"
                title="Insert image: media support is not available yet."
                disabled
              >
                🖼
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Insert link"
                title="Insert link: rich text is not enabled yet."
                disabled
              >
                ↗
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Horizontal rule"
                title="Insert a horizontal rule"
                disabled={!focusedField}
                onClick={() => insertIntoFocused("\n---\n")}
              >
                —
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Bulleted list"
                title="Prefix the selected lines with bullets"
                disabled={!focusedField}
                onClick={() => prefixLines(() => "• ")}
              >
                •≡
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Numbered list"
                title="Prefix the selected lines with numbers"
                disabled={!focusedField}
                onClick={() => prefixLines((index) => `${index + 1}. `)}
              >
                1≡
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Indent"
                title="Indent the selected lines"
                disabled={!focusedField}
                onClick={() => indentLines(1)}
              >
                →
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Outdent"
                title="Outdent the selected lines"
                disabled={!focusedField}
                onClick={() => indentLines(-1)}
              >
                ←
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Trademark"
                title="Insert ™"
                disabled={!focusedField}
                onClick={insertTrademark}
              >
                ™
              </button>
              {(
                [
                  ["<abbr>", "Insert abbreviation"],
                  ["{}", "Insert math"],
                  ["<>", "HTML source"],
                ] as const
              ).map(([glyph, label]) => (
                <button
                  key={label}
                  className={styles.iconButton}
                  type="button"
                  aria-label={label}
                  title={`${label}: not available yet (plain-text fields).`}
                  disabled
                >
                  {glyph}
                </button>
              ))}
              {isClozeType ? (
                <>
                  <span className={styles.toolDivider} aria-hidden="true" />
                  <button
                    className={styles.toolButton}
                    type="button"
                    onClick={wrapCloze}
                    disabled={!focusedField}
                    title="Wrap the selection in {{cN::…}}"
                  >
                    Cloze
                  </button>
                  <select
                    className={styles.ordinal}
                    aria-label="Cloze number"
                    value={clozeOrdinal}
                    onChange={(event) => setClozeOrdinal(Number(event.target.value))}
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((ordinal) => (
                      <option key={ordinal} value={ordinal}>
                        c{ordinal}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
            </div>
            <div className={styles.formatRow}>
              <span className={styles.toolHint}>
                {focusedField
                  ? `${focusedField} · ${(fields[focusedField] ?? "").length} chars`
                  : "Plain-text fields · rich text and media are coming later"}
              </span>
            </div>
          </div>
          </div>

          <form
            id={formId}
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {(selectedType?.fields ?? []).map((field) => (
              <div className={styles.fieldBlock} key={field.name}>
                <div className={styles.fieldHeader}>
                  <button
                    className={styles.fieldToggle}
                    type="button"
                    aria-expanded={!collapsedFields[field.name]}
                    aria-label={`Toggle ${field.name} field`}
                    onClick={() => toggleField(field.name)}
                  >
                    <span className={styles.fieldChevron} aria-hidden="true">
                      {collapsedFields[field.name] ? "▸" : "▾"}
                    </span>
                    <span className={styles.fieldName}>
                      {field.name}
                      {field.required ? (
                        <span className={styles.required}> *</span>
                      ) : null}
                    </span>
                  </button>
                  <div className={styles.fieldHeaderActions}>
                    <span className={styles.fieldCount}>
                      {(fields[field.name] ?? "").length}
                    </span>
                    <button
                      className={styles.fieldClearButton}
                      type="button"
                      aria-label={`Clear ${field.name} field`}
                      title="Clear this field"
                      onClick={() => clearField(field.name)}
                    >
                      ×
                    </button>
                    <button
                      className={styles.fieldSourceButton}
                      type="button"
                      disabled
                      title="HTML source view is not available yet; fields are plain text."
                      aria-label={`${field.name} HTML source`}
                    >
                      &lt;&gt;
                    </button>
                  </div>
                </div>
                {!collapsedFields[field.name] ? (
                  <textarea
                    className={styles.fieldTextarea}
                    aria-label={field.name}
                    ref={(element) => {
                      fieldRefs.current[field.name] = element;
                      resizeTextarea(element);
                    }}
                    rows={1}
                    value={fields[field.name] ?? ""}
                    style={{
                      direction: field.rtl ? "rtl" : undefined,
                      fontFamily: field.font_name ?? undefined,
                      fontSize: field.font_size ? `${field.font_size}px` : undefined,
                    }}
                    placeholder={
                      field.name === clozeFieldName && isClozeType
                        ? "Cloze text with {{c1::deletions}}"
                        : undefined
                    }
                    onFocus={() => setFocusedField(field.name)}
                    onChange={(event) => {
                      setFields((current) => ({
                        ...current,
                        [field.name]: event.target.value,
                      }));
                      resizeTextarea(event.currentTarget);
                    }}
                  />
                ) : null}
              </div>
            ))}
            {supportsOptions ? (
              <fieldset className={styles.options}>
                <legend>Options</legend>
                {options.map((option, index) => (
                  <div className={styles.optionRow} key={option.option_id ?? `new-${index}`}>
                    <input
                      aria-label={`Option ${index + 1}`}
                      value={option.text}
                      onChange={(event) => updateOption(index, { text: event.target.value })}
                    />
                    <label className={styles.checkbox}>
                      <input
                        type="checkbox"
                        checked={option.is_correct}
                        onChange={(event) =>
                          updateOption(index, { is_correct: event.target.checked })
                        }
                      />
                      Correct
                    </label>
                    <button
                      className={styles.link}
                      type="button"
                      disabled={options.length <= 2}
                      onClick={() =>
                        setOptions((current) =>
                          current.filter((_item, position) => position !== index),
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  className={styles.ghost}
                  type="button"
                  disabled={options.length >= 8}
                  onClick={() =>
                    setOptions((current) => [
                      ...current,
                      { text: "", is_correct: false },
                    ])
                  }
                >
                  Add option
                </button>
                <p className={styles.hint}>Normal authoring uses 2–5 options; the hard cap is 8.</p>
              </fieldset>
            ) : null}


          </form>

            <div className={styles.tagsBar}>
            <span className={styles.tagsLabel}>Tags</span>
            <input
              className={styles.tagsInput}
              aria-label="Tags"
              value={tagsText}
              placeholder="comma separated"
              onChange={(event) => setTagsText(event.target.value)}
            />
          </div>

          <div className={styles.actions}>
              <span
                className={styles.actionStatus}
                data-testid="note-action-status"
                aria-live="polite"
              >
                Retention:{" "}
                {retentionMixed
                  ? "Mixed"
                  : retention === null
                    ? "Inherit"
                    : `${Math.round(retention * 100)}%`}
                {" · "}Priority: {priorityLabel}
              </span>
              <div className={styles.chipWrap}>
                <button
                  className={styles.moreButton}
                  type="button"
                  aria-label="Retention and priority"
                  aria-haspopup="menu"
                  aria-expanded={openMenu === "retention"}
                  onClick={() =>
                    setOpenMenu((current) =>
                      current === "retention" ? null : "retention",
                    )
                  }
                >
                  ⋯
                </button>
                {openMenu === "retention" ? (
                  <div
                    className={`${styles.popover} ${styles.popoverUp}`}
                    role="menu"
                    aria-label="Retention and priority"
                  >
                    <p className={styles.menuHeading}>Retention</p>
                    <button
                      className={styles.menuItem}
                      type="button"
                      role="menuitemradio"
                      aria-checked={retention === null && !retentionMixed}
                      onClick={() => {
                        setRetention(null);
                        setRetentionMixed(false);
                        setRetentionTouched(true);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Inherit</span>
                    </button>
                    <div className={styles.retentionRow}>
                      {[...retentionOptions]
                        .sort((left, right) => left - right)
                        .map((value) => (
                          <button
                            key={value}
                            className={styles.retentionBox}
                            type="button"
                            role="menuitemradio"
                            aria-checked={retention === value && !retentionMixed}
                            onClick={() => {
                              setRetention(value);
                              setRetentionMixed(false);
                              setRetentionTouched(true);
                              setOpenMenu(null);
                            }}
                          >
                            {Math.round(value * 100)}%
                          </button>
                        ))}
                    </div>
                    <div className={styles.divider} />
                    <p className={styles.menuHeading}>Priority</p>
                    {[...labels]
                      .sort((left, right) => right.priority - left.priority)
                      .map((label) => (
                        <button
                          key={label.priority}
                          className={styles.menuItem}
                          type="button"
                          role="menuitemradio"
                          aria-checked={priority === label.priority}
                          onClick={() => {
                            setPriority(label.priority);
                            setOpenMenu(null);
                          }}
                        >
                          <span>{label.label}</span>
                          <span className={styles.menuHint}>{label.priority}</span>
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
              <span className={styles.actionsSpacer} aria-hidden="true" />
              <div className={styles.chipWrap}>
                <button
                  className={styles.ghost}
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={openMenu === "notes"}
                  onClick={() => void openNotePicker()}
                >
                  {embedded ? "Open" : "Open note…"}
                </button>
              </div>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => beginNew(noteTypes, decks, typeKey, deckId)}
              >
                {embedded ? "New" : "New note"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  setPreviewRevealed(false);
                  setPreviewSelected(null);
                  setPreviewOpen(true);
                }}
              >
                Preview
              </button>
              <button
                className={styles.primary}
                type="submit"
                form={formId}
                disabled={busy || !deckId}
              >
                {busy ? "Saving…" : "Save"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => beginNew(noteTypes, decks, typeKey, deckId)}
              >
                Cancel
              </button>
              {mode === "edit" ? (
                <button
                  className={styles.danger}
                  type="button"
                  onClick={() => void removeNote()}
                  disabled={busy}
                >
                  {confirmDelete ? "Confirm delete note" : "Delete note"}
                </button>
              ) : null}
            </div>
        </div>
      </div>

      {newDeckOpen ? (
        <div
          className={styles.dialogBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setNewDeckOpen(false);
            }
          }}
        >
          <form
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label="New deck"
            onSubmit={(event) => {
              event.preventDefault();
              void createDeck();
            }}
          >
            <header className={styles.dialogHeader}>
              <h2>New deck</h2>
              <div className={styles.dialogHeaderActions}>
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Close new deck"
                  onClick={() => setNewDeckOpen(false)}
                >
                  ×
                </button>
              </div>
            </header>
            <label className={styles.label}>
              <span>Deck name</span>
              <input
                autoFocus
                aria-label="New deck name"
                placeholder="Parent::Child"
                value={newDeckName}
                onChange={(event) => setNewDeckName(event.target.value)}
              />
            </label>
            {newDeckError ? (
              <p className={styles.error} role="alert">
                {newDeckError}
              </p>
            ) : null}
            <footer className={styles.dialogActions}>
              <span className={styles.dialogSpacer} />
              <button
                className={styles.primary}
                type="submit"
                disabled={busy || !newDeckName.trim() || decks.length === 0}
              >
                Add deck
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => setNewDeckOpen(false)}
              >
                Cancel
              </button>
            </footer>
          </form>
        </div>
      ) : null}

      {openMenu === "notes" ? (
        <div
          className={styles.dialogBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setOpenMenu(null);
            }
          }}
        >
          <div
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label="Open note"
          >
            <header className={styles.dialogHeader}>
              <h2>Open note</h2>
              <div className={styles.dialogHeaderActions}>
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Close open note"
                  onClick={() => setOpenMenu(null)}
                >
                  ×
                </button>
              </div>
            </header>
            <input
              className={styles.pickerSearch}
              aria-label="Search notes"
              placeholder="Search notes…"
              value={pickerQuery}
              onChange={(event) => setPickerQuery(event.target.value)}
              autoFocus
            />
            {pickerBusy ? <p className={styles.hint}>Loading notes…</p> : null}
            <ul className={styles.pickerList}>
              {pickerResults.map((note) => (
                <li key={note.note_id}>
                  <button
                    className={styles.pickerItem}
                    type="button"
                    onClick={() => {
                      startEdit(note);
                      setOpenMenu(null);
                    }}
                  >
                    <span className={styles.notePreview}>{previewText(note)}</span>
                    <span className={styles.noteMeta}>
                      {noteTypes.find((type) => type.key === note.note_type)?.name ??
                        note.note_type}{" "}
                      · {note.cards.length} card
                      {note.cards.length === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
              {!pickerBusy && pickerResults.length === 0 ? (
                <li className={styles.hint}>No matching notes.</li>
              ) : null}
            </ul>
          </div>
        </div>
      ) : null}

      {previewOpen && selectedType ? (
        <div
          className={styles.dialogBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setPreviewOpen(false);
            }
          }}
        >
          <div
            className={`${styles.dialog} ${styles.previewWindow}`}
            role="dialog"
            aria-modal="true"
            aria-label="Preview"
          >
            <header className={styles.dialogHeader}>
              <h2>Preview</h2>
              <div className={styles.dialogHeaderActions}>
                <HelpButton
                  topic="note-editor"
                  hint="Preview shows the card as it will be reviewed, before saving."
                  subject="preview"
                />
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setPreviewOpen(false)}
                >
                  ×
                </button>
              </div>
            </header>
            {cards.length > 1 ? (
              <div className={styles.previewTabs}>
                {cards.map((card, index) => (
                  <button
                    key={card.key}
                    className={
                      index === previewIndex
                        ? styles.previewTabActive
                        : styles.previewTab
                    }
                    type="button"
                    aria-pressed={index === previewIndex}
                    onClick={() => {
                      setPreviewIndex(index);
                      // Each card starts unrevealed: revealing one card must
                      // not carry the answer onto the next.
                      setPreviewRevealed(false);
                      setPreviewSelected(null);
                    }}
                  >
                    {isClozeType ? card.label : `Card ${index + 1}`}
                  </button>
                ))}
              </div>
            ) : null}
            <div className={styles.previewWindowBody}>
              <article className={styles.previewReviewCard}>
                <p className={styles.previewReviewQuestion}>
                  {preview.question || (
                    <span className={styles.placeholder}>Empty front</span>
                  )}
                </p>

                {supportsOptions && preview.options.length ? (
                  <ul className={styles.previewReviewOptions}>
                    {preview.options.map((option, index) => {
                      const correct = preview.correct.includes(option);
                      const selected = previewSelected === index;
                      const className = !previewRevealed
                        ? styles.previewReviewOption
                        : correct
                          ? styles.previewReviewOptionCorrect
                          : selected
                            ? styles.previewReviewOptionWrong
                            : styles.previewReviewOptionMuted;
                      return (
                        <li key={`${option}-${index}`}>
                          <button
                            className={className}
                            type="button"
                            disabled={previewRevealed}
                            onClick={() => {
                              setPreviewSelected(index);
                              setPreviewRevealed(true);
                            }}
                          >
                            {option}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}

                {previewRevealed ? (
                  <p className={styles.previewReviewAnswer}>
                    {preview.answer || (
                      <span className={styles.placeholder}>Empty back</span>
                    )}
                  </p>
                ) : supportsOptions ? null : (
                  <button
                    className={styles.previewReviewPrimary}
                    type="button"
                    onClick={() => setPreviewRevealed(true)}
                  >
                    Show answer
                  </button>
                )}

                {previewRevealed ? (
                  <div className={styles.previewReviewRatings}>
                    {(["Again", "Hard", "Good", "Easy"] as const).map((label) => (
                      <button
                        key={label}
                        className={styles.previewReviewRating}
                        type="button"
                        title="Preview only — nothing is recorded"
                        onClick={() => {
                          setPreviewRevealed(false);
                          setPreviewSelected(null);
                        }}
                      >
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </article>
            </div>
            <footer className={styles.dialogActions}>
              <span className={styles.dialogSpacer} />
              <button
                className={styles.primary}
                type="button"
                onClick={() => setPreviewOpen(false)}
              >
                Close
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {pendingTypeChange && selectedType ? (
        <div
          className={styles.dialogBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setPendingTypeChange(null);
            }
          }}
        >
          <div
            className={styles.dialog}
            role="alertdialog"
            aria-modal="true"
            aria-label="Change note type"
          >
            <header className={styles.dialogHeader}>
              <h2>Change note type?</h2>
            </header>
            {(() => {
              const target = noteTypes.find(
                (type) => type.key === pendingTypeChange,
              );
              if (!target) {
                return null;
              }
              const lost = selectedType.fields
                .filter(
                  (field) =>
                    !target.fields.some((entry) => entry.name === field.name),
                )
                .map((field) => field.name);
              return (
                <div className={styles.fieldDetails}>
                  <p className={styles.dialogNote}>
                    “{selectedType.name}” ({selectedType.fields.length} fields) maps
                    its values by name onto “{target.name}” ({target.fields.length}{" "}
                    fields). Values in fields the new type does not have are
                    discarded, and the note&apos;s cards are rebuilt.
                  </p>
                  {lost.length ? (
                    <p className={styles.fieldWarning} role="alert">
                      These values will be lost: {lost.join(", ")}.
                    </p>
                  ) : null}
                </div>
              );
            })()}
            <footer className={styles.dialogActions}>
              <span className={styles.dialogSpacer} />
              <button
                className={styles.primary}
                type="button"
                onClick={() => void confirmTypeChange()}
              >
                Change note type
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => setPendingTypeChange(null)}
              >
                Cancel
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {typePickerOpen ? (
        <NoteTypePickerDialog
          noteTypes={noteTypes}
          selectedKey={typeKey}
          onChoose={(key) => {
            setTypePickerOpen(false);
            if (mode === "edit" && selectedNote) {
              requestTypeChange(key);
            } else {
              changeType(key);
            }
          }}
          onManage={() => {
            setTypePickerOpen(false);
            setManageTypesOpen(true);
          }}
          onClose={() => setTypePickerOpen(false)}
        />
      ) : null}

      {manageTypesOpen ? (
        <ManageNoteTypesDialog
          noteTypes={noteTypes}
          onClose={() => {
            setManageTypesOpen(false);
            setTypePickerOpen(true);
          }}
          onChanged={async () => {
            await refreshReferenceData();
          }}
        />
      ) : null}

      {fieldsDialog && selectedType
        ? createPortal(
            <div
              className={`${styles.dialogBackdrop} ${styles.fieldsBackdrop}`}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) {
                  setFieldsDialog(false);
                }
              }}
            >
              <div
                className={`${styles.dialog} ${styles.fieldsWindow}`}
                role="dialog"
                aria-modal="true"
                aria-label={`Fields for ${selectedType.name}`}
                style={{
                  transform: `translate(${fieldsOffset.x}px, ${fieldsOffset.y}px)`,
                }}
              >
                <header
                  className={`${styles.dialogHeader} ${styles.cardsHeader}`}
                  onPointerDown={beginFieldsDrag}
                  onPointerMove={moveFieldsDrag}
                  onPointerUp={endFieldsDrag}
                  onPointerCancel={endFieldsDrag}
                >
                  <h2>Fields for {selectedType.name}</h2>
                  <div className={styles.dialogHeaderActions}>
                    <button
                      className={styles.dialogClose}
                      type="button"
                      aria-label="Detach window"
                      title="Open in its own window"
                      onClick={detachFieldsWindow}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <HelpButton
                      topic="note-types"
                      hint="Fields are the note's content slots; saving a built-in type copies it into your profile first."
                      subject="note-type fields"
                    />
                    <button
                      className={styles.dialogClose}
                      type="button"
                      aria-label="Close fields dialog"
                      onClick={() => setFieldsDialog(false)}
                    >
                      ×
                    </button>
                  </div>
                </header>
                <FieldsEditor
                  noteType={selectedType}
                  onSaved={handleFieldsSaved}
                  onClose={() => setFieldsDialog(false)}
                />
              </div>
            </div>,
            document.body,
          )
        : null}

      {cardsDialog && selectedType
        ? createPortal(
            <div
              className={`${styles.dialogBackdrop} ${styles.cardsBackdrop}`}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) {
                  setCardsDialog(false);
                }
              }}
            >
          <div
            className={`${styles.dialog} ${styles.cardsWindow}`}
            role="dialog"
            aria-modal="true"
            aria-label={`Card types for ${selectedType.name}`}
            style={{
              transform: `translate(${cardsOffset.x}px, ${cardsOffset.y}px)`,
            }}
          >
            <header
              className={`${styles.dialogHeader} ${styles.cardsHeader}`}
              onPointerDown={beginCardsDrag}
              onPointerMove={moveCardsDrag}
              onPointerUp={endCardsDrag}
              onPointerCancel={endCardsDrag}
            >
              <h2>Card types for {selectedType.name}</h2>
              <div className={styles.dialogHeaderActions}>
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Detach window"
                  title="Open in its own window"
                  onClick={detachCardsWindow}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                <HelpButton
                  topic="card-types"
                  hint="Each template creates one card type; saving updates every note of this type."
                  subject="card types"
                />
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Close card types dialog"
                  onClick={() => setCardsDialog(false)}
                >
                  ×
                </button>
              </div>
            </header>
            <TemplatesEditor
              noteType={selectedType}
              sampleFields={fields}
              onSaved={handleNoteTypeSaved}
              onClose={() => setCardsDialog(false)}
            />
            {selectedNote?.cards.length ? (
              <section className={styles.savedCards}>
                <h3>Saved cards</h3>
                <ul>
                  {selectedNote.cards.map((card) => (
                    <li key={card.card_definition_id}>
                      <span className={styles.cardTemplateName}>{card.template}</span>
                      <span>{STATE_LABELS[card.state] ?? `State ${card.state}`}</span>
                      <span>due {new Date(card.due).toLocaleDateString()}</span>
                      <button
                        className={styles.link}
                        type="button"
                        disabled={busy}
                        onClick={() => void removeCard(card.card_definition_id)}
                      >
                        Delete card
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
            </div>,
            document.body,
          )
        : null}
        </>
      )}
    </section>
  );
}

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
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import {
  createDeckPath,
  deckPathLabel,
  parseDeckPath,
} from "../../shell/deckPath";
import styles from "./NotesPanel.module.css";

type Mode = "new" | "edit";
type MenuId = "fields" | "cards" | "priority" | "retention" | "notes" | null;

interface OptionDraft {
  option_id?: string;
  text: string;
  is_correct: boolean;
}

interface PreviewCard {
  key: string;
  label: string;
  templateKey: string;
  ordinal: number;
}

interface PreviewContent {
  question: string;
  answer: string;
  options: string[];
  correct: string[];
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
const PANE_MODE_KEY = "fsrs-cards.notes.pane-mode.v1";

type PaneMode = "split" | "preview" | "editor";
const PANE_MODE_ORDER: PaneMode[] = ["split", "preview", "editor"];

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
    const raw = localStorage.getItem(PANE_MODE_KEY);
    return raw === "preview" || raw === "editor" ? raw : "split";
  } catch {
    return "split";
  }
}

function nextPaneMode(mode: PaneMode): PaneMode {
  const index = PANE_MODE_ORDER.indexOf(mode);
  return PANE_MODE_ORDER[(index + 1) % PANE_MODE_ORDER.length] ?? "split";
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
  if (note.note_type === "multiple_choice") {
    return note.fields.prompt ?? "(no prompt)";
  }
  if (note.note_type === "cloze") {
    return clozeAnswer(note.fields.text ?? "");
  }
  return note.fields.front ?? "(empty)";
}

function clozeOrdinals(text: string): number[] {
  const ordinals = new Set<number>();
  for (const match of text.matchAll(CLOZE_PATTERN)) {
    ordinals.add(Number(match[1]));
  }
  return [...ordinals].sort((left, right) => left - right);
}

function clozeQuestion(text: string, ordinal: number): string {
  return text.replace(CLOZE_PATTERN, (match, rawOrdinal, content) =>
    Number(rawOrdinal) === ordinal ? "[...]" : content,
  );
}

function clozeAnswer(text: string): string {
  return text.replace(CLOZE_PATTERN, (_match, _ordinal, content) => content);
}

function renderFields(
  template: Record<string, unknown>,
  fields: Record<string, string>,
): { question: string; answer: string } {
  const render = (value: unknown) =>
    String(value ?? "").replace(FIELD_TOKEN, (_match, name: string) => fields[name] ?? "");
  return {
    question: render(template.question),
    answer: render(template.answer),
  };
}

function previewCards(
  noteType: NoteTypeOut | undefined,
  fields: Record<string, string>,
): PreviewCard[] {
  if (!noteType) {
    return [];
  }
  if (noteType.key === "cloze") {
    return clozeOrdinals(fields.text ?? "").map((ordinal) => ({
      key: `cloze-${ordinal}`,
      label: `Cloze ${ordinal}`,
      templateKey: "cloze",
      ordinal,
    }));
  }
  return noteType.templates.map((template) => ({
    key: `${template.key}-${template.ordinal}`,
    label: template.name,
    templateKey: template.key,
    ordinal: template.ordinal,
  }));
}

function renderPreview(
  noteType: NoteTypeOut | undefined,
  card: PreviewCard | undefined,
  fields: Record<string, string>,
  options: OptionDraft[],
): PreviewContent {
  if (!noteType || !card) {
    return { question: "", answer: "", options: [], correct: [] };
  }
  if (noteType.key === "cloze") {
    const text = fields.text ?? "";
    return {
      question: clozeQuestion(text, card.ordinal),
      answer: clozeAnswer(text),
      options: [],
      correct: [],
    };
  }
  const template =
    noteType.templates.find((entry) => entry.key === card.templateKey) ??
    noteType.templates[0];
  const rendered = template ? renderFields(template.render, fields) : { question: "", answer: "" };
  const correct = options.filter((option) => option.is_correct).map((option) => option.text);
  return {
    question: rendered.question || fields.prompt || "",
    answer: noteType.key === "multiple_choice" ? correct.join(" / ") || rendered.answer : rendered.answer,
    options:
      noteType.key === "multiple_choice"
        ? options.map((option) => option.text).filter(Boolean)
        : [],
    correct: noteType.key === "multiple_choice" ? correct : [],
  };
}

export function NotesPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const initialDeckId =
    instance.type === "notes" ? instance.config.deckId ?? "" : "";
  const initialNoteId =
    instance.type === "notes" ? instance.config.noteId ?? null : null;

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
  const [previewSide, setPreviewSide] = useState<"front" | "back">("front");
  const [previewWidth, setPreviewWidth] = useState(readPreviewWidth);
  const [paneMode, setPaneMode] = useState<PaneMode>(readPaneMode);
  const [resizing, setResizing] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [clozeOrdinal, setClozeOrdinal] = useState(1);
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerNotes, setPickerNotes] = useState<NoteOut[]>([]);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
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
  const cards = useMemo(() => previewCards(selectedType, fields), [fields, selectedType]);
  const activeCard = cards[Math.min(previewIndex, Math.max(0, cards.length - 1))];
  const preview = useMemo(
    () => renderPreview(selectedType, activeCard, fields, options),
    [activeCard, fields, options, selectedType],
  );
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
      setOptions(key === "multiple_choice" ? defaultOptions() : []);
      setTagsText("");
      setPriority(3);
      setRetention(null);
      setRetentionMixed(false);
      setRetentionTouched(false);
      setPreviewIndex(0);
      setPreviewSide("front");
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
    setPreviewSide("front");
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
      if (!target?.closest(`.${styles.chipWrap}`)) {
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

  function changeType(nextKey: string) {
    setTypeKey(nextKey);
    const type = noteTypes.find((candidate) => candidate.key === nextKey);
    const empty: Record<string, string> = {};
    for (const field of type?.fields ?? []) {
      empty[field.name] = "";
    }
    setFields(empty);
    setOptions(nextKey === "multiple_choice" ? defaultOptions() : []);
    setPreviewIndex(0);
    setPreviewSide("front");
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
          options: typeKey === "multiple_choice" ? payloadOptions : [],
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
          ...(typeKey === "multiple_choice" ? { options: payloadOptions } : {}),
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
        setError("Deck paths cannot contain empty segments. Use Name::Subdeck.");
      }
      return;
    }
    setBusy(true);
    setError(null);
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
      events.emit("decks.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the deck.");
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

  function focusField(name: string) {
    setOpenMenu(null);
    setFocusedField(name);
    const element = fieldRefs.current[name];
    element?.scrollIntoView({ block: "center" });
    element?.focus();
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

  function clearFocusedField() {
    if (!focusedField) {
      return;
    }
    setFields((current) => ({ ...current, [focusedField]: "" }));
    fieldRefs.current[focusedField]?.focus();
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
    const onMove = (moveEvent: PointerEvent) => {
      const percent = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      latest = Math.min(70, Math.max(20, percent));
      setPreviewWidth(latest);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      persistPreviewWidth(latest);
      setResizing(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function resizeWithKeyboard(delta: number) {
    const next = Math.min(70, Math.max(20, previewWidth + delta));
    setPreviewWidth(next);
    persistPreviewWidth(next);
  }

  function cyclePaneMode() {
    setPaneMode((current) => {
      const next = nextPaneMode(current);
      persistPaneMode(next);
      return next;
    });
  }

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

  const savedCardByKey = useMemo(() => {
    const map = new Map<string, NoteOut["cards"][number]>();
    for (const card of selectedNote?.cards ?? []) {
      map.set(`${card.template}-${card.ordinal}`, card);
    }
    return map;
  }, [selectedNote]);

  return (
    <section className={styles.panel} data-testid="notes-panel" aria-label={instance.title}>
      {!ready ? (
        <p className={styles.loading}>Loading notes…</p>
      ) : (
        <>
      <header className={styles.topbar}>
        <label className={styles.topField}>
          <span>Type</span>
          <select
            aria-label="Note type"
            value={typeKey}
            onChange={(event) => changeType(event.target.value)}
            disabled={mode === "edit"}
          >
            {noteTypes.map((noteType) => (
              <option key={noteType.key} value={noteType.key}>
                {noteType.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.topField}>
          <span>Deck</span>
          <select
            aria-label="Note deck"
            value={deckId}
            onChange={(event) => setDeckId(event.target.value)}
          >
            <option value="">Choose a deck…</option>
            {decks.map((deck) => (
              <option key={deck.deck_id} value={deck.deck_id}>
                {deckPathLabel(deck, deckById)}
              </option>
            ))}
          </select>
        </label>

        <div className={`${styles.topField} ${styles.topOption}`}>
          <span>Retention</span>
          <div className={styles.chipWrap}>
          <button
            className={styles.chip}
            type="button"
            aria-label={`Retention: ${
              retentionMixed
                ? "Mixed"
                : retention === null
                  ? "Inherit"
                  : `${Math.round(retention * 100)}%`
            }`}
            aria-haspopup="listbox"
            aria-expanded={openMenu === "retention"}
            onClick={() =>
              setOpenMenu((current) => (current === "retention" ? null : "retention"))
            }
          >
            <span className={styles.chipValue}>
              {retentionMixed
                ? "Mixed"
                : retention === null
                  ? "Inherit"
                  : `${Math.round(retention * 100)}%`}
            </span>
            <span className={styles.chipCaret} aria-hidden="true">▾</span>
          </button>
          {openMenu === "retention" ? (
            <div className={styles.popover} role="listbox" aria-label="Card retention">
              <button
                className={styles.menuItem}
                type="button"
                role="option"
                aria-selected={retention === null && !retentionMixed}
                onClick={() => {
                  setRetention(null);
                  setRetentionMixed(false);
                  setRetentionTouched(true);
                  setOpenMenu(null);
                }}
              >
                <span>Inherit</span>
              </button>
              <div className={styles.divider} />
              <div className={styles.retentionRow}>
                {[...retentionOptions]
                  .sort((left, right) => left - right)
                  .map((value) => (
                    <button
                      key={value}
                      className={styles.retentionBox}
                      type="button"
                      role="option"
                      aria-selected={retention === value && !retentionMixed}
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
            </div>
          ) : null}
          </div>
        </div>

        <div className={`${styles.topField} ${styles.topOption}`}>
          <span>Priority</span>
          <div className={styles.chipWrap}>
          <button
            className={styles.chip}
            type="button"
            aria-label={`Priority: ${priorityLabel} (${priority})`}
            aria-haspopup="listbox"
            aria-expanded={openMenu === "priority"}
            onClick={() =>
              setOpenMenu((current) => (current === "priority" ? null : "priority"))
            }
          >
            <span className={styles.chipValue}>
              {priorityLabel} ({priority})
            </span>
            <span className={styles.chipCaret} aria-hidden="true">▾</span>
          </button>
          {openMenu === "priority" ? (
            <div className={styles.popover} role="listbox" aria-label="Card priority">
              {[...labels]
                .sort((left, right) => right.priority - left.priority)
                .map((label) => (
                  <button
                    key={label.priority}
                    className={styles.menuItem}
                    type="button"
                    role="option"
                    aria-selected={priority === label.priority}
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
        </div>

        <div className={styles.topActions}>
          <button
            className={styles.primary}
            type="button"
            onClick={() => beginNew(noteTypes, decks)}
          >
            New note
          </button>
          <div className={styles.chipWrap}>
            <button
              className={styles.ghost}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={openMenu === "notes"}
              onClick={() => void openNotePicker()}
            >
              Open note…
            </button>
            {openMenu === "notes" ? (
              <div className={`${styles.popover} ${styles.notePicker}`} role="dialog" aria-label="Open note">
                <input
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
                          {note.note_type} · {note.cards.length} card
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
            ) : null}
          </div>
          <button
            className={styles.ghost}
            type="button"
            aria-label="Cycle pane layout"
            title={
              paneMode === "split"
                ? "Panes: split → preview only"
                : paneMode === "preview"
                  ? "Panes: preview only → editor only"
                  : "Panes: editor only → split"
            }
            data-pane-mode={paneMode}
            onClick={cyclePaneMode}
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
              {paneMode === "preview" ? (
                <rect x="2.5" y="3.5" width="11" height="9" fill="currentColor" opacity="0.35" />
              ) : paneMode === "editor" ? (
                <rect x="7" y="3.5" width="6.5" height="9" fill="currentColor" opacity="0.35" />
              ) : (
                <line x1="6.5" y1="2.5" x2="6.5" y2="13.5" stroke="currentColor" />
              )}
            </svg>
          </button>
          <span className={styles.modePill}>{mode === "edit" ? "Saved" : "Draft"}</span>
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.body} ref={bodyRef}>
        {paneMode !== "editor" ? (
          <>
        <aside
          className={paneMode === "preview" ? styles.previewPaneFull : styles.previewPane}
          aria-label="Note preview"
          style={paneMode === "split" ? { flexBasis: `${previewWidth}%` } : undefined}
        >
          {cards.length > 1 ? (
            <div className={styles.previewTabs}>
              {cards.map((card, index) => (
                <button
                  key={card.key}
                  className={index === previewIndex ? styles.previewTabActive : styles.previewTab}
                  type="button"
                  onClick={() => {
                    setPreviewIndex(index);
                    setPreviewSide("front");
                  }}
                >
                  {selectedType?.key === "cloze" ? card.label : `Card ${index + 1}`}
                </button>
              ))}
            </div>
          ) : null}
          {activeCard ? (
            <article className={styles.previewCard}>
              <p className={styles.previewKicker}>{selectedType?.name}</p>
              {previewSide === "front" ? (
                <>
                  <p className={styles.previewQuestion}>
                    {preview.question || <span className={styles.placeholder}>Empty front</span>}
                  </p>
                  {preview.options.length ? (
                    <ul className={styles.previewOptions}>
                      {preview.options.map((option, index) => (
                        <li key={`${option}-${index}`} className={styles.previewOption}>
                          {option}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <div className={styles.previewAnswer}>
                  <span className={styles.previewAnswerLabel}>Back</span>
                  <p>{preview.answer || <span className={styles.placeholder}>Empty back</span>}</p>
                  {preview.options.length ? (
                    <p className={styles.previewCorrect}>
                      Correct: {preview.correct.join(" / ") || "—"}
                    </p>
                  ) : null}
                </div>
              )}
              <div className={styles.previewSideToggle}>
                <button
                  className={previewSide === "front" ? styles.sideActive : styles.sideButton}
                  type="button"
                  aria-pressed={previewSide === "front"}
                  onClick={() => setPreviewSide("front")}
                >
                  Front
                </button>
                <button
                  className={previewSide === "back" ? styles.sideActive : styles.sideButton}
                  type="button"
                  aria-pressed={previewSide === "back"}
                  onClick={() => setPreviewSide("back")}
                >
                  Back
                </button>
              </div>
            </article>
          ) : (
            <div className={styles.previewEmpty}>
              <p>No cards yet.</p>
              {typeKey === "cloze" ? (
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
            className={styles.resizeHandle}
            role="separator"
            aria-label="Resize preview"
            aria-orientation="vertical"
            aria-valuenow={Math.round(previewWidth)}
            aria-valuemin={20}
            aria-valuemax={70}
            tabIndex={0}
            data-active={resizing ? "true" : "false"}
            onPointerDown={startPreviewResize}
            onKeyDown={(event) => {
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

        {paneMode !== "preview" ? (
        <div className={styles.editor}>
          <div className={styles.editorToolbar} role="toolbar" aria-label="Text editing">
            <div className={styles.chipWrap}>
              <button
                className={styles.toolButton}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === "fields"}
                onClick={() =>
                  setOpenMenu((current) => (current === "fields" ? null : "fields"))
                }
              >
                Fields…
              </button>
              {openMenu === "fields" ? (
                <div className={styles.popover} role="menu" aria-label="Fields">
                  {(selectedType?.fields ?? []).map((field) => (
                    <button
                      key={field.name}
                      className={styles.menuItem}
                      type="button"
                      role="menuitem"
                      onClick={() => focusField(field.name)}
                    >
                      <span>{field.name}</span>
                      <span className={styles.menuHint}>
                        {field.required ? "required" : "optional"}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className={styles.chipWrap}>
              <button
                className={styles.toolButton}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === "cards"}
                onClick={() =>
                  setOpenMenu((current) => (current === "cards" ? null : "cards"))
                }
              >
                Cards…
              </button>
              {openMenu === "cards" ? (
                <div className={`${styles.popover} ${styles.cardsMenu}`} role="menu" aria-label="Cards">
                  {cards.length ? (
                    cards.map((card, index) => {
                      const saved = savedCardByKey.get(`${card.templateKey}-${card.ordinal}`);
                      return (
                        <div key={card.key} className={styles.cardMenuItem}>
                          <button
                            className={styles.menuItem}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setPreviewIndex(index);
                              setOpenMenu(null);
                            }}
                          >
                            <span>{card.label}</span>
                            {saved ? (
                              <span className={styles.menuHint}>
                                {STATE_LABELS[saved.state] ?? `State ${saved.state}`}
                              </span>
                            ) : (
                              <span className={styles.menuHint}>New</span>
                            )}
                          </button>
                          {saved ? (
                            <button
                              className={styles.cardDelete}
                              type="button"
                              onClick={() => void removeCard(saved.card_definition_id)}
                              disabled={busy}
                            >
                              Delete card
                            </button>
                          ) : null}
                        </div>
                      );
                    })
                  ) : (
                    <p className={styles.hint}>No cards generated yet.</p>
                  )}
                </div>
              ) : null}
            </div>

            {typeKey === "cloze" ? (
              <>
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
                <button
                  className={styles.toolButton}
                  type="button"
                  onClick={wrapCloze}
                  disabled={!focusedField}
                >
                  Cloze
                </button>
              </>
            ) : null}

            <button
              className={styles.toolButton}
              type="button"
              onClick={clearFocusedField}
              disabled={!focusedField}
            >
              Clear field
            </button>
            <span className={styles.toolHint}>
              {focusedField
                ? `${focusedField} · ${(fields[focusedField] ?? "").length} chars`
                : "Plain-text fields"}
            </span>
          </div>

          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {(selectedType?.fields ?? []).map((field) => (
              <label className={styles.label} key={field.name}>
                <span>
                  {field.name}
                  {field.required ? <span className={styles.required}> *</span> : null}
                </span>
                <textarea
                  ref={(element) => {
                    fieldRefs.current[field.name] = element;
                  }}
                  rows={field.name === "text" || field.name === "back" ? 4 : 2}
                  value={fields[field.name] ?? ""}
                  placeholder={
                    field.name === "text" && typeKey === "cloze"
                      ? "Cloze text with {{c1::deletions}}"
                      : undefined
                  }
                  onFocus={() => setFocusedField(field.name)}
                  onChange={(event) =>
                    setFields((current) => ({
                      ...current,
                      [field.name]: event.target.value,
                    }))
                  }
                />
              </label>
            ))}

            {typeKey === "multiple_choice" ? (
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

            <label className={styles.label}>
              <span>Tags</span>
              <input
                value={tagsText}
                placeholder="comma separated"
                onChange={(event) => setTagsText(event.target.value)}
              />
            </label>

            {mode === "new" ? (
              <div className={styles.deckCreate}>
                <input
                  aria-label="New deck name"
                  placeholder="Create deck: Parent::Child"
                  value={newDeckName}
                  onChange={(event) => setNewDeckName(event.target.value)}
                />
                <button
                  className={styles.ghost}
                  type="button"
                  onClick={() => void createDeck()}
                  disabled={busy || !newDeckName.trim() || decks.length === 0}
                >
                  Add deck
                </button>
              </div>
            ) : null}

            <div className={styles.actions}>
              <button
                className={styles.primary}
                type="submit"
                disabled={busy || !deckId}
              >
                {busy ? "Saving…" : mode === "new" ? "Create note" : "Save changes"}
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
          </form>
        </div>
        ) : null}
      </div>
        </>
      )}
    </section>
  );
}

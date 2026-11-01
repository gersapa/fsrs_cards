import type {
  DeckOut,
  NoteOut,
  NoteTypeOut,
  OptionInput,
  PresetOut,
  PriorityLabelOut,
  TagOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import { deckPathLabel, parseDeckPath } from "./deckPath";
import styles from "./NotesPanel.module.css";

type Mode = "none" | "new" | "edit";

interface OptionDraft {
  option_id?: string;
  text: string;
  is_correct: boolean;
}

const STATE_LABELS = ["New", "Learning", "Review", "Relearning"] as const;

function previewText(note: NoteOut): string {
  if (note.note_type === "multiple_choice") {
    return note.fields.prompt ?? "(no prompt)";
  }
  if (note.note_type === "cloze") {
    return (note.fields.text ?? "")
      .replace(/\{\{c\d+::/g, "")
      .replace(/\}\}/g, "");
  }
  return note.fields.front ?? "(empty)";
}

function defaultOptions(): OptionDraft[] {
  return [
    { text: "", is_correct: true },
    { text: "", is_correct: false },
  ];
}

export function NotesPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [presets, setPresets] = useState<PresetOut[]>([]);
  const [labels, setLabels] = useState<PriorityLabelOut[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [notes, setNotes] = useState<NoteOut[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [deckFilter, setDeckFilter] = useState("");
  const [mode, setMode] = useState<Mode>("none");
  const [selectedNote, setSelectedNote] = useState<NoteOut | null>(null);
  const [typeKey, setTypeKey] = useState("basic");
  const [deckId, setDeckId] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<OptionDraft[]>([]);
  const [tagsText, setTagsText] = useState("");
  const [priority, setPriority] = useState(3);
  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const defaultDeckId = useMemo(
    () =>
      decks.find((deck) => deck.name === "Default")?.deck_id ??
      decks[0]?.deck_id ??
      "",
    [decks],
  );
  const [newDeckName, setNewDeckName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selectedType = useMemo(
    () => noteTypes.find((noteType) => noteType.key === typeKey),
    [noteTypes, typeKey],
  );

  const loadNotes = useCallback(
    async (deck: string) => {
      const page = await client.listNotes(deck ? { deckId: deck, limit: 100 } : { limit: 100 });
      setNotes(page.items);
      setNextCursor(page.next_cursor ?? null);
    },
    [client],
  );

  const refreshReferenceData = useCallback(async () => {
    const [types, deckList, presetList, labelList, tagList] = await Promise.all([
      client.listNoteTypes(),
      client.listDecks(),
      client.listPresets(),
      client.listPriorityLabels(),
      client.listTags(),
    ]);
    setNoteTypes(types);
    setDecks(deckList);
    setPresets(presetList);
    setLabels(labelList);
    setTags(tagList);
    setDeckId((current) =>
      deckList.some((deck) => deck.deck_id === current)
        ? current
        : (deckList.find((deck) => deck.name === "Default")?.deck_id ??
          deckList[0]?.deck_id ??
          ""),
    );
    return deckList;
  }, [client]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refreshReferenceData();
        if (!active) {
          return;
        }
        await loadNotes("");
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Could not load the library.");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadNotes, refreshReferenceData]);

  useEffect(() => {
    let active = true;
    loadNotes(deckFilter).catch((caught: unknown) => {
      if (active) {
        setError(caught instanceof Error ? caught.message : "Could not load notes.");
      }
    });
    return () => {
      active = false;
    };
  }, [deckFilter, loadNotes]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void refreshReferenceData()
        .then(() => loadNotes(deckFilter))
        .catch((caught: unknown) => {
          if (active) {
            setError(
              caught instanceof Error ? caught.message : "Could not refresh the library.",
            );
          }
        });
    };
    const offLibrary = events.on("library.changed", refresh);
    const offDecks = events.on("decks.changed", refresh);
    return () => {
      active = false;
      offLibrary();
      offDecks();
    };
  }, [deckFilter, events, loadNotes, refreshReferenceData]);

  function startNew(nextTypeKey?: string) {
    const type = nextTypeKey
      ? noteTypes.find((candidate) => candidate.key === nextTypeKey)
      : noteTypes[0];
    const key = type?.key ?? "basic";
    const emptyFields: Record<string, string> = {};
    for (const field of type?.fields ?? []) {
      emptyFields[field.name] = "";
    }
    setMode("new");
    setSelectedNote(null);
    setTypeKey(key);
    setFields(emptyFields);
    setOptions(key === "multiple_choice" ? defaultOptions() : []);
    setTagsText("");
    setPriority(3);
    setDeckId(deckFilter || defaultDeckId);
    setConfirmDelete(false);
    setError(null);
  }

  function startEdit(note: NoteOut) {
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
    setConfirmDelete(false);
    setError(null);
  }

  function changeType(nextKey: string) {
    setTypeKey(nextKey);
    const type = noteTypes.find((candidate) => candidate.key === nextKey);
    const emptyFields: Record<string, string> = {};
    for (const field of type?.fields ?? []) {
      emptyFields[field.name] = "";
    }
    setFields(emptyFields);
    setOptions(nextKey === "multiple_choice" ? defaultOptions() : []);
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
        });
        setSelectedNote(created);
        setMode("edit");
        events.emit("note.saved", { noteId: created.note_id });
      } else if (mode === "edit" && selectedNote) {
        const updated = await client.updateNote(selectedNote.note_id, {
          fields,
          ...(typeKey === "multiple_choice" ? { options: payloadOptions } : {}),
          tags: cleanTags,
          priority,
        });
        setSelectedNote(updated);
        events.emit("note.saved", { noteId: updated.note_id });
      }
      await refreshReferenceData();
      await loadNotes(deckFilter);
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
      setMode("none");
      setSelectedNote(null);
      setConfirmDelete(false);
      events.emit("note.deleted", { noteId: deletedId });
      events.emit("cards.changed", {});
      await refreshReferenceData();
      await loadNotes(deckFilter);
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
      await loadNotes(deckFilter);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the card.");
    } finally {
      setBusy(false);
    }
  }

  async function createDeck() {
    const preset = presets[0];
    const parts = parseDeckPath(newDeckName);
    if (!preset) {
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
      let parentId: string | null = null;
      let finalDeckId = "";
      let knownDecks = decks;
      for (const name of parts) {
        let deck = knownDecks.find(
          (candidate) =>
            candidate.parent_id === parentId && candidate.name === name,
        );
        if (!deck) {
          deck = await client.createDeck({
            name,
            preset_id: preset.preset_id,
            parent_id: parentId,
          });
          knownDecks = [...knownDecks, deck];
        }
        parentId = deck.deck_id;
        finalDeckId = deck.deck_id;
      }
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

  async function loadMore() {
    if (!nextCursor) {
      return;
    }
    try {
      const page = await client.listNotes({
        ...(deckFilter ? { deckId: deckFilter } : {}),
        limit: 100,
        cursor: nextCursor,
      });
      setNotes((current) => [...current, ...page.items]);
      setNextCursor(page.next_cursor ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load more notes.");
    }
  }

  return (
    <section className={styles.panel} data-testid="notes-panel" aria-label={instance.title}>
      <aside className={styles.library}>
        <div className={styles.toolbar}>
          <select
            aria-label="Deck filter"
            value={deckFilter}
            onChange={(event) => setDeckFilter(event.target.value)}
          >
            <option value="">All decks</option>
            {decks.map((deck) => (
              <option key={deck.deck_id} value={deck.deck_id}>
                {deckPathLabel(deck, deckById)}
              </option>
            ))}
          </select>
          <button className={styles.primary} type="button" onClick={() => startNew()}>
            New note
          </button>
        </div>

        <ul className={styles.noteList}>
          {notes.map((note) => (
            <li key={note.note_id}>
              <button
                type="button"
                className={selectedNote?.note_id === note.note_id ? styles.noteActive : styles.noteItem}
                onClick={() => startEdit(note)}
              >
                <span className={styles.notePreview}>{previewText(note)}</span>
                <span className={styles.noteMeta}>
                  {note.note_type} · {note.cards.length} card
                  {note.cards.length === 1 ? "" : "s"}
                  {note.tags.length ? ` · ${note.tags.join(", ")}` : ""}
                </span>
              </button>
            </li>
          ))}
          {notes.length === 0 ? (
            <li className={styles.empty}>No notes yet. Create one to generate FSRS cards.</li>
          ) : null}
        </ul>
        {nextCursor ? (
          <button className={styles.link} type="button" onClick={loadMore}>
            Load more
          </button>
        ) : null}

        <div className={styles.deckCreate}>
          <input
            aria-label="New deck name"
            placeholder="Parent::Child"
            value={newDeckName}
            onChange={(event) => setNewDeckName(event.target.value)}
          />
          <button
            className={styles.ghost}
            type="button"
            onClick={createDeck}
            disabled={busy || presets.length === 0}
          >
            Add deck
          </button>
        </div>
        <p className={styles.hint}>
          Use <code>::</code> for subdecks, e.g.{" "}
          <code>USMLE::Step1::Cardiology</code>. Tags may use the same hierarchy.
        </p>
        <p className={styles.hint}>
          {tags.length
            ? `Tags: ${tags.map((tag) => `${tag.name} (${tag.note_count})`).join(", ")}`
            : "Tags appear here once notes use them."}
        </p>
      </aside>

      <div className={styles.editor}>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        {mode === "none" ? (
          <div className={styles.placeholder}>
            <h1>Notes</h1>
            <p>
              Select a note or create a new one. Notes are authored content; cards are the FSRS
              scheduling units they generate.
            </p>
            <button className={styles.primary} type="button" onClick={() => startNew()}>
              New note
            </button>
          </div>
        ) : (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <header className={styles.formHeader}>
              <h1>{mode === "new" ? "New note" : "Edit note"}</h1>
              <span className={styles.modePill}>{mode === "edit" ? "Saved" : "Draft"}</span>
            </header>

            <div className={styles.row}>
              <label className={styles.label}>
                Note type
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
              <label className={styles.label}>
                Deck
                <select
                  aria-label="Note deck"
                  value={deckId}
                  onChange={(event) => setDeckId(event.target.value)}
                >
                  {decks.map((deck) => (
                    <option key={deck.deck_id} value={deck.deck_id}>
                      {deck.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.label}>
                Priority
                <select
                  value={priority}
                  onChange={(event) => setPriority(Number(event.target.value))}
                >
                  {(labels.length
                    ? labels
                    : [1, 2, 3, 4, 5].map((value) => ({
                        priority: value,
                        label: String(value),
                      }))
                  ).map((label) => (
                    <option key={label.priority} value={label.priority}>
                      {label.priority} · {label.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {(selectedType?.fields ?? []).map((field) => (
              <label className={styles.label} key={field.name}>
                {field.name}
                <textarea
                  rows={field.name === "text" || field.name === "back" ? 4 : 2}
                  value={fields[field.name] ?? ""}
                  placeholder={
                    field.name === "text" && typeKey === "cloze"
                      ? "Cloze text with {{c1::deletions}}"
                      : undefined
                  }
                  onChange={(event) =>
                    setFields((current) => ({ ...current, [field.name]: event.target.value }))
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
              Tags
              <input
                value={tagsText}
                placeholder="comma separated"
                onChange={(event) => setTagsText(event.target.value)}
              />
            </label>

            {selectedNote ? (
              <div className={styles.cards}>
                <h2>Cards</h2>
                <ul>
                  {selectedNote.cards.map((card) => (
                    <li key={card.card_definition_id} className={styles.cardRow}>
                      <span className={styles.cardTemplate}>{card.template}</span>
                      <span>{STATE_LABELS[card.state] ?? `State ${card.state}`}</span>
                      <span>due {new Date(card.due).toLocaleDateString()}</span>
                      <span>priority {card.priority}</span>
                      <span>reps {card.reps}</span>
                      <button
                        className={styles.link}
                        type="button"
                        onClick={() => void removeCard(card.card_definition_id)}
                      >
                        Delete card
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className={styles.actions}>
              <button className={styles.primary} type="submit" disabled={busy}>
                {busy ? "Saving…" : mode === "new" ? "Create note" : "Save changes"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => {
                  setMode("none");
                  setSelectedNote(null);
                  setError(null);
                }}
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
        )}
      </div>
    </section>
  );
}

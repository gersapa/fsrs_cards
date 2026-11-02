import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { useServices } from "../shell/PanelServicesContext";
import { fieldDescription } from "./preview";
import styles from "./editors.module.css";

interface FieldDraft {
  originalName: string | null;
  name: string;
  description: string;
  fontName: string;
  fontSize: number;
  htmlEditor: boolean;
  rtl: boolean;
  collapsed: boolean;
  excludeFromSearch: boolean;
}

function draftsFrom(noteType: NoteTypeOut): FieldDraft[] {
  return noteType.fields.map((field) => ({
    originalName: field.name,
    name: field.name,
    // Keep an unset description empty; the button-by-button hint is only a
    // placeholder, so saving an untouched field list stores no boilerplate.
    description: field.description ?? "",
    fontName: field.font_name ?? "Segoe UI",
    fontSize: field.font_size ?? 13,
    htmlEditor: field.html_editor,
    rtl: field.rtl,
    collapsed: field.collapsed,
    excludeFromSearch: field.exclude_from_search,
  }));
}

function sortIndexFrom(noteType: NoteTypeOut): number {
  return Math.max(
    0,
    noteType.fields.findIndex((field) => field.sort_field),
  );
}

export interface FieldSaveChanges {
  renamed: Record<string, string>;
  removed: string[];
}

/** Editable field list shared by the Fields dialog and the Note Types panel. */
export function FieldsEditor({
  noteType,
  onSaved,
  onClose,
  onFocusField,
  showClose = true,
}: {
  noteType: NoteTypeOut;
  onSaved: (
    updated: NoteTypeOut,
    changes: FieldSaveChanges,
  ) => Promise<void> | void;
  onClose?: () => void;
  onFocusField?: (name: string) => void;
  showClose?: boolean;
}) {
  const { client } = useServices();
  const [drafts, setDrafts] = useState<FieldDraft[]>(() => draftsFrom(noteType));
  const [index, setIndex] = useState(0);
  const [sortIndex, setSortIndex] = useState(() => sortIndexFrom(noteType));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{
    kind: "add" | "rename";
    value: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reposition, setReposition] = useState(false);

  useEffect(() => {
    setDrafts(draftsFrom(noteType));
    setSortIndex(sortIndexFrom(noteType));
    setIndex(0);
    setPrompt(null);
    setConfirmDelete(false);
    setReposition(false);
    setError(null);
  }, [noteType]);

  const selected = drafts[index];

  function update(position: number, patch: Partial<FieldDraft>) {
    setDrafts((current) =>
      current.map((draft, at) => (at === position ? { ...draft, ...patch } : draft)),
    );
  }

  function submitPrompt() {
    if (!prompt) {
      return;
    }
    const value = prompt.value.trim();
    if (!value) {
      return;
    }
    if (prompt.kind === "add") {
      setDrafts((current) => [
        ...current,
        {
          originalName: null,
          name: value,
          description: "",
          fontName: "Segoe UI",
          fontSize: 13,
          htmlEditor: false,
          rtl: false,
          collapsed: false,
          excludeFromSearch: false,
        },
      ]);
      setIndex(drafts.length);
    } else {
      update(index, { name: value });
    }
    setPrompt(null);
    setError(null);
  }

  function deleteSelected() {
    if (drafts.length <= 1) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDrafts((current) => current.filter((_draft, at) => at !== index));
    setIndex((current) => Math.max(0, Math.min(current, drafts.length - 2)));
    if (sortIndex >= drafts.length - 1) {
      setSortIndex(Math.max(0, drafts.length - 2));
    }
    setConfirmDelete(false);
    setReposition(false);
    setError(null);
  }

  function move(delta: number) {
    const target = index + delta;
    if (target < 0 || target >= drafts.length) {
      return;
    }
    setDrafts((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item) {
        next.splice(target, 0, item);
      }
      return next;
    });
    if (sortIndex === index) {
      setSortIndex(target);
    } else if (sortIndex === target) {
      setSortIndex(index);
    }
    setIndex(target);
  }

  async function save() {
    if (busy) {
      return;
    }
    const names = drafts.map((draft) => draft.name.trim().toLowerCase());
    if (drafts.some((draft) => !draft.name.trim())) {
      setError("Every field needs a name.");
      return;
    }
    if (new Set(names).size !== names.length) {
      setError("Field names must be unique.");
      return;
    }
    const renamed: Record<string, string> = {};
    const kept = new Set<string>();
    for (const draft of drafts) {
      if (draft.originalName) {
        kept.add(draft.originalName);
        if (draft.originalName !== draft.name.trim()) {
          renamed[draft.originalName] = draft.name.trim();
        }
      }
    }
    const removed = noteType.fields
      .map((field) => field.name)
      .filter((name) => !kept.has(name));
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateNoteTypeFields(noteType.note_type_id, {
        fields: drafts.map((draft) => ({
          name: draft.name.trim(),
          original_name: draft.originalName,
          description: draft.description || null,
          font_name: draft.fontName || null,
          font_size: draft.fontSize,
          html_editor: draft.htmlEditor,
          rtl: draft.rtl,
          collapsed: draft.collapsed,
          exclude_from_search: draft.excludeFromSearch,
        })),
        sort_field_index: sortIndex,
      });
      setDrafts(draftsFrom(updated));
      setSortIndex(sortIndexFrom(updated));
      await onSaved(updated, { renamed, removed });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the fields.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.editor}>
      <div className={styles.body}>
        <div className={styles.split}>
          <ul className={styles.list} aria-label="Fields">
            {drafts.map((draft, at) => (
              <li key={`${draft.originalName ?? "new"}-${at}`}>
                <button
                  className={at === index ? styles.rowActive : styles.row}
                  type="button"
                  aria-current={at === index}
                  onClick={() => {
                    setIndex(at);
                    setConfirmDelete(false);
                    setPrompt(null);
                  }}
                >
                  <span className={styles.ordinal}>{at + 1}:</span>
                  <span>{draft.name || "(unnamed)"}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.buttons}>
            <button
              className={styles.secondary}
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                setPrompt({ kind: "add", value: "" });
              }}
            >
              Add
            </button>
            <button
              className={styles.secondary}
              type="button"
              disabled={drafts.length <= 1 || busy}
              onClick={deleteSelected}
            >
              {confirmDelete ? "Confirm delete" : "Delete"}
            </button>
            <button
              className={styles.secondary}
              type="button"
              disabled={!selected}
              onClick={() => {
                setConfirmDelete(false);
                setPrompt({ kind: "rename", value: selected?.name ?? "" });
              }}
            >
              Rename
            </button>
            <button
              className={styles.secondary}
              type="button"
              aria-pressed={reposition}
              onClick={() => setReposition((current) => !current)}
            >
              Reposition
            </button>
            {reposition ? (
              <>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(-1)}
                >
                  ↑ Move up
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={index >= drafts.length - 1}
                  onClick={() => move(1)}
                >
                  ↓ Move down
                </button>
              </>
            ) : null}
          </div>
        </div>

        {prompt ? (
          <form
            className={styles.promptRow}
            onSubmit={(event) => {
              event.preventDefault();
              submitPrompt();
            }}
          >
            <input
              autoFocus
              aria-label={prompt.kind === "add" ? "New field name" : "Rename field"}
              value={prompt.value}
              onChange={(event) =>
                setPrompt({ ...prompt, value: event.target.value })
              }
            />
            <button
              className={styles.primary}
              type="submit"
              disabled={!prompt.value.trim()}
            >
              {prompt.kind === "add" ? "Add field" : "Rename field"}
            </button>
            <button
              className={styles.secondary}
              type="button"
              onClick={() => setPrompt(null)}
            >
              Cancel
            </button>
          </form>
        ) : null}

        {confirmDelete && selected ? (
          <p className={styles.warning} role="alert">
            Deleting “{selected.name}” removes its content from every note of this
            note type and its references from the templates. Press Delete again to
            confirm.
          </p>
        ) : null}

        {selected ? (
          <div className={styles.detail}>
            <label className={styles.field}>
              <span>Description</span>
              <input
                value={selected.description}
                placeholder={fieldDescription(selected.name)}
                onChange={(event) =>
                  update(index, { description: event.target.value })
                }
              />
            </label>
            <div className={styles.fontRow}>
              <label className={styles.field}>
                <span>Editing Font</span>
                <select
                  value={selected.fontName}
                  onChange={(event) =>
                    update(index, { fontName: event.target.value })
                  }
                >
                  {[
                    "Segoe UI",
                    "Arial",
                    "Consolas",
                    "Times New Roman",
                    "Georgia",
                  ].map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span>Size</span>
                <input
                  type="number"
                  min={6}
                  max={72}
                  value={selected.fontSize}
                  onChange={(event) =>
                    update(index, {
                      fontSize: Number(event.target.value) || 13,
                    })
                  }
                />
              </label>
            </div>
            <fieldset className={styles.optionSet}>
              <legend>Options</legend>
              <label className={styles.optionLine}>
                <input
                  type="radio"
                  name={`sort-field-${noteType.note_type_id}`}
                  checked={sortIndex === index}
                  onChange={() => setSortIndex(index)}
                />{" "}
                Sort by this field in browser
              </label>
              <label className={styles.optionLine}>
                <input
                  type="checkbox"
                  checked={selected.rtl}
                  onChange={(event) =>
                    update(index, { rtl: event.target.checked })
                  }
                />{" "}
                Reverse text direction (RTL)
              </label>
              <label className={styles.optionLine}>
                <input
                  type="checkbox"
                  checked={selected.htmlEditor}
                  onChange={(event) =>
                    update(index, { htmlEditor: event.target.checked })
                  }
                />{" "}
                Use HTML editor by default
              </label>
              <label className={styles.optionLine}>
                <input
                  type="checkbox"
                  checked={selected.collapsed}
                  onChange={(event) =>
                    update(index, { collapsed: event.target.checked })
                  }
                />{" "}
                Collapse by default
              </label>
              <label className={styles.optionLine}>
                <input
                  type="checkbox"
                  checked={selected.excludeFromSearch}
                  onChange={(event) =>
                    update(index, { excludeFromSearch: event.target.checked })
                  }
                />{" "}
                Exclude from unqualified searches (slower)
              </label>
            </fieldset>
            <p className={styles.note}>
              Editing a built-in note type copies it into your profile the first
              time, and your notes move with the copy. Renamed fields keep their
              content and update the templates.
            </p>
          </div>
        ) : null}

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className={styles.footer}>
        <span className={styles.spacer} />
        {onFocusField ? (
          <button
            className={styles.secondary}
            type="button"
            disabled={!selected}
            onClick={() => selected && onFocusField(selected.name)}
          >
            Focus field
          </button>
        ) : null}
        <button className={styles.primary} type="button" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button>
        {showClose && onClose ? (
          <button className={styles.secondary} type="button" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
    </div>
  );
}

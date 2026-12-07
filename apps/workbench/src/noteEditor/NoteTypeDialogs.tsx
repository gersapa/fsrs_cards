import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import { DialogFrame } from "../shell/DialogFrame";
import { isQuickAddCompatible } from "../noteTypes/quickAdd";
import { useServices } from "../shell/PanelServicesContext";
import pickerStyles from "../shell/Picker.module.css";
import styles from "./NoteTypeDialogs.module.css";

function message(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

type ManageMode =
  | { kind: "list" }
  | { kind: "add" }
  | { kind: "rename" }
  | { kind: "options" };

export function ManageNoteTypesDialog({
  noteTypes,
  onClose,
  onChanged,
}: {
  noteTypes: NoteTypeOut[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { client } = useServices();
  const [selectedId, setSelectedId] = useState(noteTypes[0]?.note_type_id ?? "");
  const [mode, setMode] = useState<ManageMode>({ kind: "list" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selected =
    noteTypes.find((type) => type.note_type_id === selectedId) ?? noteTypes[0];

  function resetTransient() {
    setConfirmDelete(false);
    setError(null);
    setNotice(null);
  }

  async function removeSelected() {
    if (!selected) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      setError(null);
      setNotice(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.deleteNoteType(selected.note_type_id);
      await onChanged();
      setNotice(`Deleted “${selected.name}”.`);
      setSelectedId("");
    } catch (caught) {
      setError(message(caught, "Could not delete the note type."));
    } finally {
      setConfirmDelete(false);
      setBusy(false);
    }
  }

  if (mode.kind === "add") {
    return (
      <NoteTypeNameDialog
        title="Add Note Type"
        submitLabel="Add"
        initialName=""
        noteTypes={noteTypes}
        onCancel={() => setMode({ kind: "list" })}
        onSubmit={async (name, cloneFrom) => {
          setBusy(true);
          try {
            await client.createNoteType({
              name,
              clone_from: cloneFrom ?? "basic",
              reuse_reserved_name: false,
            });
            await onChanged();
            setNotice(`Added “${name}”.`);
            setMode({ kind: "list" });
            resetTransient();
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  if (mode.kind === "rename" && selected) {
    return (
      <NoteTypeNameDialog
        title="Rename Note Type"
        submitLabel="Rename"
        initialName={selected.name}
        noteTypes={noteTypes}
        onCancel={() => setMode({ kind: "list" })}
        onSubmit={async (name) => {
          setBusy(true);
          try {
            await client.renameNoteType(selected.note_type_id, {
              name,
              reuse_reserved_name: false,
            });
            await onChanged();
            setNotice(`Renamed to “${name}”.`);
            setMode({ kind: "list" });
            resetTransient();
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  if (mode.kind === "options" && selected) {
    return (
      <NoteTypeOptionsDialog
        noteType={selected}
        onCancel={() => setMode({ kind: "list" })}
        onSaved={async () => {
          await onChanged();
          setNotice(`Saved options for “${selected.name}”.`);
          setMode({ kind: "list" });
          resetTransient();
        }}
      />
    );
  }

  return (
    <DialogFrame
      helpTopic="note-types"
      testId="note-type-dialog"
      title="Note Types"
      subject="note types"
      hint="Add, rename, delete, or configure the note types in this library."
      className={styles.manageWindow}
      onClose={onClose}
    >
      <div className={styles.manageBody}>
        <ul className={pickerStyles.list} role="listbox" aria-label="Note types">
          {noteTypes.map((type) => (
            <li key={type.note_type_id}>
              <button
                className={
                  type.note_type_id === selected?.note_type_id
                    ? pickerStyles.rowActive
                    : pickerStyles.row
                }
                type="button"
                role="option"
                aria-selected={type.note_type_id === selected?.note_type_id}
                onClick={() => {
                  setSelectedId(type.note_type_id);
                  resetTransient();
                }}
              >
                <span>{type.name}</span>
                <span className={pickerStyles.rowMeta}>
                  {type.note_count} note{type.note_count === 1 ? "" : "s"}
                </span>
              </button>
            </li>
          ))}
          {noteTypes.length === 0 ? (
            <li className={pickerStyles.empty}>No note types in this library.</li>
          ) : null}
        </ul>
        <div className={styles.manageButtons}>
          <button
            className={pickerStyles.secondary}
            type="button"
            disabled={busy}
            onClick={() => {
              resetTransient();
              setMode({ kind: "add" });
            }}
          >
            Add…
          </button>
          <button
            className={pickerStyles.secondary}
            type="button"
            disabled={busy || !selected}
            onClick={() => {
              resetTransient();
              setMode({ kind: "rename" });
            }}
          >
            Rename…
          </button>
          <button
            className={pickerStyles.secondary}
            type="button"
            disabled={busy || !selected}
            onClick={() => void removeSelected()}
          >
            {confirmDelete ? "Confirm delete" : "Delete"}
          </button>
          <button
            className={pickerStyles.secondary}
            type="button"
            disabled={busy || !selected}
            onClick={() => {
              resetTransient();
              setMode({ kind: "options" });
            }}
          >
            Options…
          </button>
        </div>
      </div>
      {error ? (
        <p className={pickerStyles.error} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className={pickerStyles.notice}>{notice}</p> : null}
      <footer className={pickerStyles.footer}>
        <span className={pickerStyles.spacer} />
        <button className={pickerStyles.primary} type="button" onClick={onClose}>
          Close
        </button>
      </footer>
    </DialogFrame>
  );
}

function NoteTypeNameDialog({
  title,
  submitLabel,
  initialName,
  noteTypes,
  onCancel,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  initialName: string;
  noteTypes: NoteTypeOut[];
  onCancel: () => void;
  onSubmit: (name: string, cloneFrom?: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [cloneFrom, setCloneFrom] = useState(noteTypes[0]?.key ?? "basic");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAdd = initialName === "";

  return (
    <DialogFrame
      helpTopic="note-types"
      testId="note-type-dialog"
      title={title}
      subject="note type name"
      hint="The name appears in the note-type list; a new type is filled in from a copy."
      className={pickerStyles.smallWindow}
      onClose={onCancel}
    >
      <form
        className={pickerStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || busy) {
            return;
          }
          setBusy(true);
          setError(null);
          void onSubmit(name.trim(), isAdd ? cloneFrom : undefined).catch(
            (caught: unknown) => {
              setError(message(caught, "Could not save the note type."));
              setBusy(false);
            },
          );
        }}
      >
        <label className={pickerStyles.field}>
          <span>Name</span>
          <input
            autoFocus
            value={name}
            aria-label="Note type name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {isAdd ? (
          <label className={pickerStyles.field}>
            <span>Copy fields and cards from</span>
            <select
              aria-label="Copy fields and cards from"
              value={cloneFrom}
              onChange={(event) => setCloneFrom(event.target.value)}
            >
              {noteTypes.map((type) => (
                <option key={type.note_type_id} value={type.key}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {error ? (
          <p className={pickerStyles.error} role="alert">
            {error}
          </p>
        ) : null}
        <footer className={pickerStyles.footer}>
          <span className={pickerStyles.spacer} />
          <button
            className={pickerStyles.primary}
            type="submit"
            disabled={busy || !name.trim()}
          >
            {busy ? "Saving…" : submitLabel}
          </button>
          <button className={pickerStyles.secondary} type="button" onClick={onCancel}>
            Cancel
          </button>
        </footer>
      </form>
    </DialogFrame>
  );
}

export function NoteTypeOptionsDialog({
  noteType,
  onCancel,
  onSaved,
}: {
  noteType: NoteTypeOut;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const { client } = useServices();
  const [header, setHeader] = useState(noteType.latex_header ?? "");
  const [footer, setFooter] = useState(noteType.latex_footer ?? "");
  const [svg, setSvg] = useState(noteType.latex_svg);
  const [quickAdd, setQuickAdd] = useState(noteType.quick_add);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <DialogFrame
      helpTopic="note-types"
      testId="note-type-dialog"
      title={`Options for ${noteType.name}`}
      subject={`options for ${noteType.name}`}
      hint="Fast Add availability and LaTeX settings for this note type. Cards do not render math yet; the LaTeX values are stored for later."
      className={styles.optionsWindow}
      onClose={onCancel}
    >
      <div className={styles.latexBadge}>Fast Add</div>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          checked={quickAdd}
          onChange={(event) => setQuickAdd(event.target.checked)}
        />
        Include in quick note type selector
      </label>
      {!isQuickAddCompatible(noteType) ? (
        <p className={styles.note}>
          Fast Add cannot author this note type; it will be hidden there.
        </p>
      ) : null}
      <div className={styles.latexBadge}>LaTeX</div>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          checked={svg}
          onChange={(event) => setSvg(event.target.checked)}
        />
        Create scalable images with dvisvgm
      </label>
      <label className={pickerStyles.field}>
        <span>Header</span>
        <textarea
          className={styles.codeArea}
          aria-label="LaTeX header"
          value={header}
          onChange={(event) => setHeader(event.target.value)}
        />
      </label>
      <label className={pickerStyles.field}>
        <span>Footer</span>
        <textarea
          className={`${styles.codeArea} ${styles.codeAreaShort}`}
          aria-label="LaTeX footer"
          value={footer}
          onChange={(event) => setFooter(event.target.value)}
        />
      </label>
      {error ? (
        <p className={pickerStyles.error} role="alert">
          {error}
        </p>
      ) : null}
      <footer className={pickerStyles.footer}>
        <span className={pickerStyles.spacer} />
        <button
          className={pickerStyles.primary}
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            void client
              .updateNoteTypeOptions(noteType.note_type_id, {
                latex_header: header,
                latex_footer: footer,
                latex_svg: svg,
                quick_add: quickAdd,
              })
              .then(() => onSaved())
              .catch((caught: unknown) => {
                setError(message(caught, "Could not save the options."));
                setBusy(false);
              });
          }}
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button className={pickerStyles.secondary} type="button" onClick={onCancel}>
          Cancel
        </button>
      </footer>
    </DialogFrame>
  );
}

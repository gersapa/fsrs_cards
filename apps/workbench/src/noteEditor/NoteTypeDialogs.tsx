import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useMemo, useRef, useState } from "react";

import { isQuickAddCompatible } from "../noteTypes/quickAdd";
import { HelpButton } from "../shell/HelpButton";
import { useServices } from "../shell/PanelServicesContext";
import styles from "./NoteTypeDialogs.module.css";

function message(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

function useEscape(onEscape: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onEscape();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onEscape]);
}

function Frame({
  title,
  subject,
  hint,
  className,
  onClose,
  children,
}: {
  title: string;
  subject: string;
  hint: string;
  className?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEscape(onClose);
  return (
    <div
      className={styles.backdrop}
      data-testid="note-type-dialog"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`${styles.window} ${className ?? ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className={styles.header}>
          <h2>{title}</h2>
          <div className={styles.headerActions}>
            <HelpButton topic="note-types" hint={hint} subject={subject} />
            <button
              className={styles.close}
              type="button"
              aria-label={`Close ${subject}`}
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

export function NoteTypePickerDialog({
  noteTypes,
  selectedKey,
  blockedReasons = {},
  onChoose,
  onManage,
  onClose,
}: {
  noteTypes: NoteTypeOut[];
  selectedKey: string;
  blockedReasons?: Record<string, string>;
  onChoose: (key: string) => void;
  onManage: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(() => {
    const index = noteTypes.findIndex((type) => type.key === selectedKey);
    return index >= 0 ? index : 0;
  });
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const filterRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return noteTypes;
    }
    return noteTypes.filter(
      (type) =>
        type.name.toLowerCase().includes(needle) ||
        type.fields.some((field) => field.name.toLowerCase().includes(needle)),
    );
  }, [noteTypes, query]);

  const active = results[Math.min(highlight, Math.max(0, results.length - 1))];

  const currentTypeName =
    noteTypes.find((type) => type.key === selectedKey)?.name ?? selectedKey;

  function choose(key: string): void {
    const reason = blockedReasons[key];
    if (reason) {
      setBlockedMessage(reason);
      // Return the cursor to the note's current type and clear the filter so
      // it is visible; the user can try another target or cancel.
      setQuery("");
      const index = noteTypes.findIndex((type) => type.key === selectedKey);
      setHighlight(index >= 0 ? index : 0);
      return;
    }
    onChoose(key);
  }

  function handleClose(): void {
    if (blockedMessage) {
      setBlockedMessage(null);
      return;
    }
    onClose();
  }

  useEffect(() => {
    if (!blockedMessage) {
      filterRef.current?.focus();
    }
  }, [blockedMessage]);

  return (
    <Frame
      title="Choose Note Type"
      subject="note type picker"
      hint="Pick the note type that decides which cards this note creates."
      className={styles.pickerWindow}
      onClose={handleClose}
    >
      <label className={styles.filterField}>
        <span>Filter</span>
        <input
          ref={filterRef}
          autoFocus
          aria-label="Filter note types"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlight((current) =>
                Math.min(current + 1, Math.max(0, results.length - 1)),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlight((current) => Math.max(0, current - 1));
            } else if (event.key === "Enter" && active) {
              event.preventDefault();
              choose(active.key);
            }
          }}
        />
      </label>
      <ul className={styles.list} role="listbox" aria-label="Note types">
        {results.map((type, index) => (
          <li key={type.note_type_id}>
            <button
              className={index === highlight ? styles.rowActive : styles.row}
              type="button"
              role="option"
              aria-selected={index === highlight}
              onClick={() => setHighlight(index)}
              onDoubleClick={() => choose(type.key)}
            >
              <span>{type.name}</span>
              <span className={styles.rowMeta}>
                {`${type.note_count} note${type.note_count === 1 ? "" : "s"}`}
              </span>
            </button>
          </li>
        ))}
        {results.length === 0 ? (
          <li className={styles.empty}>No note type matches this filter.</li>
        ) : null}
      </ul>
      <footer className={styles.footer}>
        <button
          className={styles.primary}
          type="button"
          disabled={!active}
          onClick={() => active && choose(active.key)}
        >
          Choose
        </button>
        <button className={styles.secondary} type="button" onClick={onManage}>
          Manage…
        </button>
        <span className={styles.spacer} />
        <button className={styles.secondary} type="button" onClick={onClose}>
          Cancel
        </button>
      </footer>
      {blockedMessage ? (
        <div
          className={styles.messageBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setBlockedMessage(null);
            }
          }}
        >
          <div
            className={styles.messageDialog}
            role="alertdialog"
            aria-modal="true"
            aria-label="Cannot change note type"
          >
            <h3>Cannot change note type</h3>
            <p className={styles.messageText}>{blockedMessage}</p>
            <p className={styles.messageText}>
              The note keeps its current type: {currentTypeName}.
            </p>
            <div className={styles.messageActions}>
              <button
                autoFocus
                className={styles.primary}
                type="button"
                onClick={() => setBlockedMessage(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Frame>
  );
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
    <Frame
      title="Note Types"
      subject="note types"
      hint="Add, rename, delete, or configure the note types in this library."
      className={styles.manageWindow}
      onClose={onClose}
    >
      <div className={styles.manageBody}>
        <ul className={styles.list} role="listbox" aria-label="Note types">
          {noteTypes.map((type) => (
            <li key={type.note_type_id}>
              <button
                className={
                  type.note_type_id === selected?.note_type_id
                    ? styles.rowActive
                    : styles.row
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
                <span className={styles.rowMeta}>
                  {type.note_count} note{type.note_count === 1 ? "" : "s"}
                </span>
              </button>
            </li>
          ))}
          {noteTypes.length === 0 ? (
            <li className={styles.empty}>No note types in this library.</li>
          ) : null}
        </ul>
        <div className={styles.manageButtons}>
          <button
            className={styles.secondary}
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
            className={styles.secondary}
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
            className={styles.secondary}
            type="button"
            disabled={busy || !selected}
            onClick={() => void removeSelected()}
          >
            {confirmDelete ? "Confirm delete" : "Delete"}
          </button>
          <button
            className={styles.secondary}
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
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className={styles.notice}>{notice}</p> : null}
      <footer className={styles.footer}>
        <span className={styles.spacer} />
        <button className={styles.primary} type="button" onClick={onClose}>
          Close
        </button>
      </footer>
    </Frame>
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
    <Frame
      title={title}
      subject="note type name"
      hint="The name appears in the note-type list; a new type is filled in from a copy."
      className={styles.smallWindow}
      onClose={onCancel}
    >
      <form
        className={styles.form}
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
        <label className={styles.field}>
          <span>Name</span>
          <input
            autoFocus
            value={name}
            aria-label="Note type name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {isAdd ? (
          <label className={styles.field}>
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
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <footer className={styles.footer}>
          <span className={styles.spacer} />
          <button
            className={styles.primary}
            type="submit"
            disabled={busy || !name.trim()}
          >
            {busy ? "Saving…" : submitLabel}
          </button>
          <button className={styles.secondary} type="button" onClick={onCancel}>
            Cancel
          </button>
        </footer>
      </form>
    </Frame>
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
    <Frame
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
      <label className={styles.field}>
        <span>Header</span>
        <textarea
          className={styles.codeArea}
          aria-label="LaTeX header"
          value={header}
          onChange={(event) => setHeader(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>Footer</span>
        <textarea
          className={`${styles.codeArea} ${styles.codeAreaShort}`}
          aria-label="LaTeX footer"
          value={footer}
          onChange={(event) => setFooter(event.target.value)}
        />
      </label>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <footer className={styles.footer}>
        <span className={styles.spacer} />
        <button
          className={styles.primary}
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
        <button className={styles.secondary} type="button" onClick={onCancel}>
          Cancel
        </button>
      </footer>
    </Frame>
  );
}

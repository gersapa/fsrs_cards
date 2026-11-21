import {
  FsrsCardsApiError,
  type NoteTypeDefaultOut,
  type NoteTypeImportInspectOut,
  type NoteTypeOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { FieldsEditor } from "../../noteTypes/FieldsEditor";
import { OptionsForm } from "../../noteTypes/OptionsForm";
import { TemplatesEditor } from "../../noteTypes/TemplatesEditor";
import { exportedFileNotice } from "../../platform/saveLocation";
import { HelpButton } from "../../shell/HelpButton";
import { usePlatform, useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import {
  importPreviewSummary,
  kindLabel,
  noteTypeExportFileName,
} from "./noteTypeTransfer";
import {
  MAX_NOTE_TYPE_LIST_WIDTH,
  MIN_NOTE_TYPE_LIST_WIDTH,
  clampNoteTypeListWidth,
  readNoteTypeListWidth,
  saveNoteTypeListWidth,
} from "./noteTypeListWidth";
import styles from "./NoteTypesPanel.module.css";

type Tab = "fields" | "templates" | "options";

type Dialog =
  | {
      kind: "clone";
      name: string;
      sourceKey: string;
      sourceName: string;
    }
  | { kind: "rename"; name: string }
  | { kind: "delete" }
  | { kind: "restore" }
  | {
      kind: "import";
      content: string;
      fileName: string;
      preview: NoteTypeImportInspectOut | null;
      name: string;
    };

/** Keep the right editor usable while the separator is dragged. */
const MIN_EDITOR_WIDTH = 260;

function message(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

function copyName(name: string, noteTypes: NoteTypeOut[]): string {
  const taken = new Set(
    noteTypes.map((type) => type.name.trim().toLowerCase()),
  );
  const base = `${name} (copy)`;
  if (!taken.has(base.toLowerCase())) {
    return base;
  }
  for (let index = 2; ; index += 1) {
    const candidate = `${name} (copy ${index})`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
}

function defaultStatus(type: NoteTypeDefaultOut): string {
  if (type.hidden) {
    return "Hidden";
  }
  return type.modified ? "Modified" : "Default";
}

export function NoteTypesPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const platform = usePlatform();
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("fields");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [defaults, setDefaults] = useState<NoteTypeDefaultOut[] | null>(null);
  const [defaultId, setDefaultId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [reservedName, setReservedName] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [listWidth, setListWidth] = useState(() => readNoteTypeListWidth());
  const listWidthRef = useRef(listWidth);
  const layoutRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ pointerId: number; left: number } | null>(null);

  const refresh = useCallback(async () => {
    const types = await client.listNoteTypes();
    setNoteTypes(types);
    setSelectedId((current) => {
      if (current && types.some((type) => type.note_type_id === current)) {
        return current;
      }
      return types[0]?.note_type_id ?? null;
    });
  }, [client]);

  useEffect(() => {
    let active = true;
    refresh()
      .catch((caught: unknown) => {
        if (active) {
          setError(message(caught, "Could not load note types."));
        }
      })
      .finally(() => {
        if (active) {
          setReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  useEffect(() => {
    const reload = () => {
      void refresh().catch((caught: unknown) => {
        setError(message(caught, "Could not refresh note types."));
      });
    };
    const unsubscribes = [
      events.on("library.changed", reload),
      events.on("noteTypes.changed", reload),
    ];
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [events, refresh]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const owner = menuRef.current?.ownerDocument ?? document;
    const closeOnOutside = (event: PointerEvent) => {
      const wrapper = menuRef.current;
      if (
        wrapper &&
        event.target instanceof Node &&
        wrapper.contains(event.target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    owner.addEventListener("pointerdown", closeOnOutside);
    owner.addEventListener("keydown", closeOnEscape);
    return () => {
      owner.removeEventListener("pointerdown", closeOnOutside);
      owner.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  const selected =
    noteTypes.find((type) => type.note_type_id === selectedId) ?? noteTypes[0];

  const filtered = useMemo(() => {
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

  function resetTransient() {
    setError(null);
    setDialogError(null);
    setNotice(null);
  }

  function applyListWidth(width: number) {
    listWidthRef.current = width;
    setListWidth(width);
  }

  function maxListWidth(): number {
    const width = layoutRef.current?.clientWidth ?? 0;
    if (width <= 0) {
      return MAX_NOTE_TYPE_LIST_WIDTH;
    }
    return Math.max(
      MIN_NOTE_TYPE_LIST_WIDTH,
      width - MIN_EDITOR_WIDTH - 6,
    );
  }

  function beginResize(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = layoutRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, left: rect.left };
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    applyListWidth(
      clampNoteTypeListWidth(event.clientX - drag.left, maxListWidth()),
    );
  }

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId);
    }
    saveNoteTypeListWidth(listWidthRef.current);
  }

  function keyResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") {
      return;
    }
    event.preventDefault();
    const available = maxListWidth();
    let next = listWidthRef.current;
    if (event.key === "ArrowLeft") {
      next -= 16;
    } else if (event.key === "ArrowRight") {
      next += 16;
    } else if (event.key === "Home") {
      next = MIN_NOTE_TYPE_LIST_WIDTH;
    } else {
      next = available;
    }
    const clamped = clampNoteTypeListWidth(next, available);
    applyListWidth(clamped);
    saveNoteTypeListWidth(clamped);
  }

  function openClone() {
    if (!selected) {
      return;
    }
    setMenuOpen(false);
    resetTransient();
    setDialog({
      kind: "clone",
      name: copyName(selected.name, noteTypes),
      sourceKey: selected.key,
      sourceName: selected.name,
    });
  }

  function openRename() {
    if (!selected) {
      return;
    }
    setMenuOpen(false);
    resetTransient();
    setDialog({ kind: "rename", name: selected.name });
  }

  function openDelete() {
    if (!selected) {
      return;
    }
    setMenuOpen(false);
    resetTransient();
    setDialog({ kind: "delete" });
  }

  async function loadDefaults() {
    try {
      const list = await client.listDefaultNoteTypes();
      setDefaults(list);
      setDefaultId(
        (list.find((type) => type.hidden) ??
          list.find((type) => type.modified) ??
          list[0])?.note_type_id ?? null,
      );
    } catch (caught) {
      setDialogError(
        message(caught, "Could not load the default note types."),
      );
    }
  }

  function openRestore() {
    setMenuOpen(false);
    resetTransient();
    setDefaults(null);
    setDefaultId(null);
    setDialog({ kind: "restore" });
    void loadDefaults();
  }

  async function exportSelected() {
    if (!selected) {
      return;
    }
    setMenuOpen(false);
    resetTransient();
    setBusy(true);
    try {
      const document = await client.exportNoteType(selected.note_type_id);
      const info = await platform
        .resolveBackend()
        .catch(() => null);
      const fileName = noteTypeExportFileName(
        selected.name,
        info?.profileName?.trim() || "default",
      );
      const result = await platform.saveTextFile(
        fileName,
        JSON.stringify(document, null, 2),
        {
          mime: "application/json",
          description: "Note type",
          extension: "fsznt",
        },
      );
      if (!result.saved) {
        setNotice("Export cancelled.");
        return;
      }
      setNotice(exportedFileNotice(`“${selected.name}”`, result));
    } catch (caught) {
      setError(message(caught, "Could not export the note type."));
    } finally {
      setBusy(false);
    }
  }

  function openImport() {
    setMenuOpen(false);
    resetTransient();
    fileInputRef.current?.click();
  }

  async function chooseImportFile(
    event: ReactChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    setDialog({
      kind: "import",
      content: "",
      fileName: file.name,
      preview: null,
      name: "",
    });
    try {
      const content = await file.text();
      const preview = await client.inspectNoteTypeImport({ content });
      setDialog((current) =>
        current?.kind === "import"
          ? {
              ...current,
              content,
              preview,
              name: preview.proposed_name,
            }
          : current,
      );
    } catch (caught) {
      setDialogError(
        message(caught, "Could not read the note type file."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function submitImport() {
    if (!dialog || dialog.kind !== "import" || !dialog.preview) {
      return;
    }
    const name = dialog.name.trim();
    if (!dialog.preview.can_import || !name) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const created = await client.importNoteType({
        content: dialog.content,
        name,
      });
      await refresh();
      setSelectedId(created.note_type_id);
      setDialog(null);
      setNotice(`Imported “${created.name}”.`);
      events.emit("noteTypes.changed", {});
    } catch (caught) {
      setDialogError(message(caught, "Could not import the note type."));
    } finally {
      setBusy(false);
    }
  }

  async function submitNameDialog(reuseReservedName = false) {
    if (!dialog || (dialog.kind !== "clone" && dialog.kind !== "rename")) {
      return;
    }
    const value = dialog.name.trim();
    if (!value) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    setReservedName(false);
    try {
      if (dialog.kind === "clone") {
        const created = await client.createNoteType({
          name: value,
          clone_from: dialog.sourceKey,
          reuse_reserved_name: reuseReservedName,
        });
        await refresh();
        setSelectedId(created.note_type_id);
        setNotice(`Cloned “${created.name}”.`);
      } else if (selected) {
        const renamed = await client.renameNoteType(selected.note_type_id, {
          name: value,
          reuse_reserved_name: reuseReservedName,
        });
        await refresh();
        setNotice(`Renamed to “${renamed.name}”.`);
      }
      setDialog(null);
      events.emit("noteTypes.changed", {});
    } catch (caught) {
      if (
        caught instanceof FsrsCardsApiError &&
        caught.code === "note_type_name_reserved"
      ) {
        setReservedName(true);
      }
      setDialogError(message(caught, "Could not save the note type."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelected() {
    if (!selected) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      await client.deleteNoteType(selected.note_type_id);
      await refresh();
      setSelectedId(null);
      setNotice(`Deleted “${selected.name}”.`);
      setDialog(null);
      events.emit("noteTypes.changed", {});
    } catch (caught) {
      setDialogError(message(caught, "Could not delete the note type."));
    } finally {
      setBusy(false);
    }
  }

  async function restoreDefault() {
    if (!defaultId) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const restored = await client.restoreNoteType(defaultId);
      await refresh();
      setSelectedId(restored.note_type_id);
      setNotice(`Restored “${restored.name}”.`);
      setDialog(null);
      events.emit("noteTypes.changed", {});
    } catch (caught) {
      setDialogError(message(caught, "Could not restore the note type."));
    } finally {
      setBusy(false);
    }
  }

  async function afterSaved(updated: NoteTypeOut) {
    await refresh();
    setSelectedId(updated.note_type_id);
    setNotice(`Saved “${updated.name}”.`);
    events.emit("noteTypes.changed", {});
  }

  const nameDialog =
    dialog?.kind === "clone" || dialog?.kind === "rename" ? dialog : null;

  return (
    <section className={styles.panel} data-testid="note-types-panel" aria-label={instance.title}>
      <input
        ref={fileInputRef}
        data-testid="note-type-import-input"
        type="file"
        accept=".fsznt,.json,application/json"
        hidden
        onChange={(event) => void chooseImportFile(event)}
      />
      {!ready ? (
        <p className={styles.loading}>Loading note types…</p>
      ) : (
        <div
          className={styles.layout}
          ref={layoutRef}
          style={
            {
              "--note-type-list-width": `${listWidth}px`,
            } as CSSProperties
          }
        >
          <aside
            className={styles.listPane}
            data-testid="note-type-list-pane"
            aria-label="Note types"
          >
            <div className={styles.listHeader}>
              <div className={styles.listHeaderTitle}>
                <div className={styles.menuWrap} ref={menuRef}>
                  <button
                    className={styles.menuButton}
                    type="button"
                    aria-label="Note type menu"
                    title="Note type menu"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => {
                      setMenuOpen((current) => !current);
                    }}
                  >
                    <MenuIcon />
                  </button>
                  {menuOpen ? (
                    <div
                      className={styles.menu}
                      role="menu"
                      aria-label="Note type menu"
                    >
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy || !selected}
                        onClick={openClone}
                      >
                        Clone…
                      </button>
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy || !selected}
                        onClick={openRename}
                      >
                        Rename…
                      </button>
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy || !selected}
                        onClick={openDelete}
                      >
                        Delete…
                      </button>
                      <div
                        className={styles.menuSeparator}
                        role="separator"
                        aria-orientation="horizontal"
                      />
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy || !selected}
                        onClick={() => void exportSelected()}
                      >
                        Export…
                      </button>
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy}
                        onClick={openImport}
                      >
                        Import…
                      </button>
                      <div
                        className={styles.menuSeparator}
                        role="separator"
                        aria-orientation="horizontal"
                      />
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy}
                        onClick={openRestore}
                      >
                        Restore…
                      </button>
                    </div>
                  ) : null}
                </div>
                <h2>Note types</h2>
              </div>
              <span className={styles.count}>{noteTypes.length}</span>
            </div>
            <input
              className={styles.search}
              aria-label="Filter note types"
              placeholder="Filter…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <ul className={styles.list}>
              {filtered.map((type) => (
                <li key={type.note_type_id}>
                  <button
                    className={
                      type.note_type_id === selected?.note_type_id
                        ? styles.rowActive
                        : styles.row
                    }
                    type="button"
                    aria-current={type.note_type_id === selected?.note_type_id}
                    onClick={() => {
                      setSelectedId(type.note_type_id);
                      resetTransient();
                    }}
                  >
                    <span className={styles.rowName}>{type.name}</span>
                    <span className={styles.rowMeta}>
                      {type.note_count} note{type.note_count === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
              {filtered.length === 0 ? (
                <li className={styles.empty}>No note types match.</li>
              ) : null}
            </ul>
          </aside>

          <div
            className={styles.listSplitter}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize note type list"
            aria-valuemin={MIN_NOTE_TYPE_LIST_WIDTH}
            aria-valuemax={MAX_NOTE_TYPE_LIST_WIDTH}
            aria-valuenow={Math.round(listWidth)}
            tabIndex={0}
            data-testid="note-type-list-separator"
            onPointerDown={beginResize}
            onPointerMove={moveResize}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onKeyDown={keyResize}
          />

          <div className={styles.workspace}>
            {selected ? (
              <>
                <header className={styles.workspaceHeader}>
                  <h2>{selected.name}</h2>
                  <HelpButton
                    topic="note-types"
                    hint="Fields hold content; templates create the card types; options store LaTeX settings."
                    subject="note types"
                  />
                </header>
                <div className={styles.tabsBar}>
                  <div
                    className={styles.tabs}
                    role="tablist"
                    aria-label="Note type editor"
                  >
                    {(
                      [
                        ["fields", "Fields"],
                        ["templates", "Templates"],
                        ["options", "Options"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        className={tab === value ? styles.tabActive : styles.tab}
                        type="button"
                        role="tab"
                        aria-selected={tab === value}
                        onClick={() => setTab(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className={styles.editorMeta}>
                    {kindLabel(selected.kind)} ·{" "}
                    {selected.note_count} note
                    {selected.note_count === 1 ? "" : "s"}
                    {selected.is_builtin ? " · built-in" : " · custom"}
                  </span>
                </div>
                <div className={styles.editorHost}>
                  {tab === "fields" ? (
                    <FieldsEditor
                      key={`fields-${selected.note_type_id}-${selected.fields.length}`}
                      noteType={selected}
                      onSaved={afterSaved}
                      showClose={false}
                    />
                  ) : tab === "templates" ? (
                    <TemplatesEditor
                      key={`templates-${selected.note_type_id}-${selected.templates.length}`}
                      noteType={selected}
                      onSaved={afterSaved}
                      showClose={false}
                    />
                  ) : (
                    <OptionsForm
                      key={`options-${selected.note_type_id}`}
                      noteType={selected}
                      onSaved={afterSaved}
                      showClose={false}
                    />
                  )}
                </div>
              </>
            ) : (
              <p className={styles.empty}>Select a note type.</p>
            )}
          </div>
        </div>
      )}

      {dialog ? (
        <div
          className={styles.backdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setDialog(null);
            }
          }}
        >
          {nameDialog ? (
            <form
              className={styles.promptDialog}
              role="dialog"
              aria-modal="true"
              aria-label={
                nameDialog.kind === "clone"
                  ? "Clone note type"
                  : "Rename note type"
              }
              onSubmit={(event) => {
                event.preventDefault();
                void submitNameDialog();
              }}
            >
              <h3>
                {nameDialog.kind === "clone"
                  ? "Clone note type"
                  : "Rename note type"}
              </h3>
              {nameDialog.kind === "clone" ? (
                <p className={styles.dialogHint}>
                  Copy fields and cards from “{nameDialog.sourceName}”.
                </p>
              ) : null}
              <label className={styles.field}>
                <span>{nameDialog.kind === "clone" ? "Name" : "New name"}</span>
                <input
                  autoFocus
                  aria-label="Note type name"
                  value={nameDialog.name}
                  onChange={(event) => {
                    const name = event.target.value;
                    setReservedName(false);
                    setDialog((current) =>
                      current &&
                      (current.kind === "clone" || current.kind === "rename")
                        ? { ...current, name }
                        : current,
                    );
                  }}
                />
              </label>
              {dialogError ? (
                <p className={styles.dialogError} role="alert">
                  {dialogError}
                </p>
              ) : null}
              <div className={styles.promptActions}>
                <span className={styles.spacer} />
                <button
                  className={styles.primary}
                  type="submit"
                  disabled={busy || !nameDialog.name.trim()}
                >
                  {busy
                    ? "Saving…"
                    : nameDialog.kind === "clone"
                      ? "Clone"
                      : "Rename"}
                </button>
                {reservedName ? (
                  <button
                    className={styles.secondary}
                    type="button"
                    disabled={busy}
                    onClick={() => void submitNameDialog(true)}
                  >
                    Reuse name
                  </button>
                ) : null}
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => setDialog(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : dialog.kind === "import" ? (
            <div
              className={styles.promptDialog}
              role="dialog"
              aria-modal="true"
              aria-label="Import note type"
            >
              <h3>Import note type</h3>
              <p className={styles.dialogHint}>{dialog.fileName}</p>
              {dialog.preview === null ? (
                <p className={styles.dialogHint}>Reading the file…</p>
              ) : (
                <>
                  <p className={styles.dialogText}>
                    {importPreviewSummary(dialog.preview)}
                  </p>
                  <label className={styles.field}>
                    <span>Name</span>
                    <input
                      autoFocus
                      aria-label="Imported note type name"
                      value={dialog.name}
                      onChange={(event) => {
                        const name = event.target.value;
                        setDialog((current) =>
                          current?.kind === "import"
                            ? { ...current, name }
                            : current,
                        );
                      }}
                    />
                  </label>
                  <p className={styles.dialogHint}>
                    Import creates a new custom type. If the name is taken, an
                    “(imported)” suffix is added.
                  </p>
                  <div className={styles.importLists}>
                    <div>
                      <h4>Fields</h4>
                      <ul>
                        {(dialog.preview.fields ?? []).map((field) => (
                          <li key={`${field.ordinal}-${field.name}`}>
                            <span>{field.name}</span>
                            <span>
                              {field.field_type}
                              {field.required ? " · required" : ""}
                              {field.sort_field ? " · sort" : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4>Card types</h4>
                      <ul>
                        {(dialog.preview.templates ?? []).map((template) => (
                          <li key={template.key}>
                            <span>{template.name}</span>
                            <span>
                              {kindLabel(template.kind)}
                              {template.answer_mode === "typed"
                                ? " · typed"
                                : ""}
                              {template.requires_field
                                ? ` · when ${template.requires_field}`
                                : ""}
                              {template.has_css ? " · CSS" : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <p className={styles.dialogHint}>
                    LaTeX header{" "}
                    {dialog.preview.options.has_latex_header ? "yes" : "no"} ·
                    footer{" "}
                    {dialog.preview.options.has_latex_footer ? "yes" : "no"} ·
                    dvisvgm{" "}
                    {dialog.preview.options.latex_svg ? "on" : "off"} ·
                    multi-answer{" "}
                    {dialog.preview.options.allows_multiple_correct
                      ? "on"
                      : "off"}{" "}
                    · Fast Add{" "}
                    {dialog.preview.options.quick_add ? "on" : "off"} · sort
                    field {dialog.preview.options.sort_field_name ?? "—"}
                  </p>
                  {(dialog.preview.warnings ?? []).length > 0 ? (
                    <ul className={styles.dialogHint}>
                      {(dialog.preview.warnings ?? []).map(
                        (warning, index) => (
                          <li key={`${warning.code}-${index}`}>
                            {warning.message}
                          </li>
                        ),
                      )}
                    </ul>
                  ) : null}
                  {(dialog.preview.errors ?? []).length > 0 ? (
                    <ul className={styles.dialogError}>
                      {(dialog.preview.errors ?? []).map((error, index) => (
                        <li key={`${error.code}-${index}`}>
                          {error.message}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
              {dialogError ? (
                <p className={styles.dialogError} role="alert">
                  {dialogError}
                </p>
              ) : null}
              <div className={styles.promptActions}>
                <HelpButton
                  topic="note-types"
                  hint="A note type file carries fields, templates, and options; import always creates a new custom type."
                  subject="note type import"
                />
                <span className={styles.spacer} />
                <button
                  className={styles.primary}
                  type="button"
                  disabled={
                    busy ||
                    !dialog.preview?.can_import ||
                    !dialog.name.trim()
                  }
                  onClick={() => void submitImport()}
                >
                  {busy ? "Importing…" : "Import"}
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => setDialog(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : dialog.kind === "delete" && selected ? (
            <div
              className={styles.promptDialog}
              role="alertdialog"
              aria-modal="true"
              aria-label="Delete note type"
            >
              <h3>Delete note type</h3>
              <p className={styles.dialogText}>
                Delete “{selected.name}”? This cannot be undone.
              </p>
              <p className={styles.dialogHint}>
                {selected.is_builtin
                  ? "This built-in is hidden for your profile only; its name "
                    + "stays reserved for it."
                  : "This custom note type will be removed. If it has deleted "
                    + "notes or old card history, a hidden copy keeps their "
                    + "review history and the name stays reserved; you can "
                    + "reuse the name explicitly later."}
              </p>
              {selected.note_count > 0 ? (
                <p className={styles.dialogWarning}>
                  {selected.note_count === 1
                    ? "1 note uses this type."
                    : `${selected.note_count} notes use this type.`}{" "}
                  Move or delete them first.
                </p>
              ) : (
                <p className={styles.dialogHint}>No notes use it.</p>
              )}
              {dialogError ? (
                <p className={styles.dialogError} role="alert">
                  {dialogError}
                </p>
              ) : null}
              <div className={styles.promptActions}>
                <span className={styles.spacer} />
                <button
                  className={styles.danger}
                  type="button"
                  disabled={busy || selected.note_count > 0}
                  onClick={() => void deleteSelected()}
                >
                  {busy ? "Deleting…" : "Delete"}
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => setDialog(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : dialog.kind === "restore" ? (
            <div
              className={styles.promptDialog}
              role="dialog"
              aria-modal="true"
              aria-label="Restore note type"
            >
              <h3>Restore note type</h3>
              <p className={styles.dialogHint}>
                Restoring unhides a default and resets its name and options.
                Customized copies and their notes are not changed.
              </p>
              {defaults === null ? (
                <p className={styles.dialogHint}>Loading default types…</p>
              ) : (
                <ul
                  className={styles.defaultsList}
                  role="listbox"
                  aria-label="Default note types"
                >
                  {defaults.map((type) => {
                    const active = type.note_type_id === defaultId;
                    return (
                      <li key={type.note_type_id}>
                        <button
                          className={
                            active ? styles.defaultRowActive : styles.defaultRow
                          }
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => setDefaultId(type.note_type_id)}
                        >
                          <span className={styles.defaultName}>
                            {type.name}
                          </span>
                          <span className={styles.defaultMeta}>
                            {defaultStatus(type)}
                            {type.current_name !== type.name
                              ? ` · ${type.current_name}`
                              : ""}
                            {" · "}
                            {type.note_count} note
                            {type.note_count === 1 ? "" : "s"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {defaults.length === 0 ? (
                    <li className={styles.empty}>No default note types.</li>
                  ) : null}
                </ul>
              )}
              {dialogError ? (
                <p className={styles.dialogError} role="alert">
                  {dialogError}
                </p>
              ) : null}
              <div className={styles.promptActions}>
                <span className={styles.spacer} />
                <button
                  className={styles.primary}
                  type="button"
                  disabled={busy || !defaultId || defaults === null}
                  onClick={() => void restoreDefault()}
                >
                  {busy ? "Restoring…" : "OK"}
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => setDialog(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {error || notice ? (
        <p
          className={error ? styles.error : styles.notice}
          role={error ? "alert" : undefined}
        >
          {error ?? notice}
        </p>
      ) : null}
    </section>
  );
}

function MenuIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 7h16M4 12h16M4 17h16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

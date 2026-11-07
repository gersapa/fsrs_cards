import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FieldsEditor } from "../../noteTypes/FieldsEditor";
import { OptionsForm } from "../../noteTypes/OptionsForm";
import { TemplatesEditor } from "../../noteTypes/TemplatesEditor";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./NoteTypesPanel.module.css";

type Tab = "fields" | "templates" | "options";
type PromptKind = "new" | "rename";

function message(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

const KIND_LABELS: Record<string, string> = {
  basic: "Basic",
  cloze: "Cloze",
  multiple_choice: "Multiple Choice",
};

export function NoteTypesPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("fields");
  const [prompt, setPrompt] = useState<{
    kind: PromptKind;
    value: string;
    cloneFrom: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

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
    return events.on("library.changed", () => {
      void refresh().catch((caught: unknown) => {
        setError(message(caught, "Could not refresh note types."));
      });
    });
  }, [events, refresh]);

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
    setNotice(null);
    setConfirmDelete(false);
  }

  async function submitPrompt() {
    if (!prompt) {
      return;
    }
    const value = prompt.value.trim();
    if (!value) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (prompt.kind === "new") {
        const created = await client.createNoteType({
          name: value,
          clone_from: prompt.cloneFrom,
        });
        await refresh();
        setSelectedId(created.note_type_id);
        setNotice(`Added “${created.name}”.`);
      } else if (selected) {
        const renamed = await client.renameNoteType(selected.note_type_id, {
          name: value,
        });
        await refresh();
        setNotice(`Renamed to “${renamed.name}”.`);
      }
      setPrompt(null);
    } catch (caught) {
      setError(message(caught, "Could not save the note type."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelected() {
    if (!selected) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.deleteNoteType(selected.note_type_id);
      await refresh();
      setSelectedId(null);
      setNotice(`Deleted “${selected.name}”.`);
    } catch (caught) {
      setError(message(caught, "Could not delete the note type."));
    } finally {
      setConfirmDelete(false);
      setBusy(false);
    }
  }

  async function afterSaved(updated: NoteTypeOut) {
    await refresh();
    setSelectedId(updated.note_type_id);
    setNotice(`Saved “${updated.name}”.`);
  }

  return (
    <section className={styles.panel} data-testid="note-types-panel" aria-label={instance.title}>
      {!ready ? (
        <p className={styles.loading}>Loading note types…</p>
      ) : (
        <div className={styles.layout}>
          <aside className={styles.listPane} aria-label="Note types">
            <div className={styles.listHeader}>
              <div className={styles.listHeaderTitle}>
                <div className={styles.menuWrap}>
                  <button
                    className={styles.menuButton}
                    type="button"
                    aria-label="Note type menu"
                    title="Note type menu"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => {
                      setConfirmDelete(false);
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
                        disabled={busy || noteTypes.length === 0}
                        onClick={() => {
                          setMenuOpen(false);
                          resetTransient();
                          setPrompt({
                            kind: "new",
                            value: "",
                            cloneFrom:
                              selected?.key ?? noteTypes[0]?.key ?? "basic",
                          });
                        }}
                      >
                        New…
                      </button>
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy || !selected}
                        onClick={() => {
                          setMenuOpen(false);
                          resetTransient();
                          setPrompt({
                            kind: "rename",
                            value: selected?.name ?? "",
                            cloneFrom: selected?.key ?? "",
                          });
                        }}
                      >
                        Rename…
                      </button>
                      <button
                        className={styles.menuItem}
                        type="button"
                        role="menuitem"
                        disabled={busy || !selected}
                        onClick={() => {
                          if (!confirmDelete) {
                            setConfirmDelete(true);
                            return;
                          }
                          setMenuOpen(false);
                          void deleteSelected();
                        }}
                      >
                        {confirmDelete ? "Confirm delete" : "Delete"}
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
                    {KIND_LABELS[selected.kind] ?? selected.kind} ·{" "}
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

      {prompt ? (
        <div
          className={styles.backdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setPrompt(null);
            }
          }}
        >
          <form
            className={styles.promptDialog}
            role="dialog"
            aria-modal="true"
            aria-label={prompt.kind === "new" ? "New note type" : "Rename note type"}
            onSubmit={(event) => {
              event.preventDefault();
              void submitPrompt();
            }}
          >
            <label className={styles.field}>
              <span>{prompt.kind === "new" ? "Name" : "New name"}</span>
              <input
                autoFocus
                aria-label="Note type name"
                value={prompt.value}
                onChange={(event) =>
                  setPrompt({ ...prompt, value: event.target.value })
                }
              />
            </label>
            {prompt.kind === "new" ? (
              <label className={styles.field}>
                <span>Copy fields and cards from</span>
                <select
                  aria-label="Copy fields and cards from"
                  value={prompt.cloneFrom}
                  onChange={(event) =>
                    setPrompt({ ...prompt, cloneFrom: event.target.value })
                  }
                >
                  {noteTypes.map((type) => (
                    <option key={type.note_type_id} value={type.key}>
                      {type.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className={styles.promptActions}>
              <span className={styles.spacer} />
              <button
                className={styles.primary}
                type="submit"
                disabled={busy || !prompt.value.trim()}
              >
                {busy ? "Saving…" : prompt.kind === "new" ? "Add" : "Rename"}
              </button>
              <button
                className={styles.secondary}
                type="button"
                onClick={() => setPrompt(null)}
              >
                Cancel
              </button>
            </div>
          </form>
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

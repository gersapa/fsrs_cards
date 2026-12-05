import type { NoteTypeOut } from "@fsrs-cards/api-client";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConfirmDialog } from "../shell/ConfirmDialog";
import {
  isCloseShortcutEvent,
  isSaveShortcutEvent,
} from "../shell/saveShortcut";

import { useServices } from "../shell/PanelServicesContext";
import { NumberInput } from "../shell/NumberInput";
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

// Default share of the width given to the field list, matching the reference
// proportion; the splitter lets the user change it while the window is open.
const DEFAULT_SPLIT = 38;

const FONT_CHOICES = [
  "Segoe UI",
  "Arial",
  "Consolas",
  "Times New Roman",
  "Georgia",
];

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
  showClose = true,
}: {
  noteType: NoteTypeOut;
  onSaved: (
    updated: NoteTypeOut,
    changes: FieldSaveChanges,
  ) => Promise<void> | void;
  onClose?: () => void;
  showClose?: boolean;
}) {
  const { client } = useServices();
  const [drafts, setDrafts] = useState<FieldDraft[]>(() => draftsFrom(noteType));
  const [index, setIndex] = useState(0);
  const [sortIndex, setSortIndex] = useState(() => sortIndexFrom(noteType));
  const [multipleCorrect, setMultipleCorrect] = useState(
    noteType.allows_multiple_correct,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{
    kind: "add" | "rename";
    value: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [organize, setOrganize] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [split, setSplit] = useState(DEFAULT_SPLIT);
  const splitRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<{
    startX: number;
    origin: number;
    width: number;
  } | null>(null);

  useEffect(() => {
    setDrafts(draftsFrom(noteType));
    setSortIndex(sortIndexFrom(noteType));
    setMultipleCorrect(noteType.allows_multiple_correct);
    setIndex(0);
    setPrompt(null);
    setConfirmDelete(false);
    setOrganize(false);
    setMenuOpen(false);
    setSplit(DEFAULT_SPLIT);
    setDragFrom(null);
    setDragOver(null);
    setError(null);
  }, [noteType]);

  const selected = drafts[index];
  const dirty = useMemo(
    () =>
      JSON.stringify(drafts) !== JSON.stringify(draftsFrom(noteType)) ||
      JSON.stringify(sortIndex) !== JSON.stringify(sortIndexFrom(noteType)) ||
      multipleCorrect !== noteType.allows_multiple_correct,
    [drafts, sortIndex, multipleCorrect, noteType],
  );

  function requestClose() {
    if (!onClose) {
      return;
    }
    if (dirty) {
      setConfirmClose(true);
      return;
    }
    onClose();
  }
  // The note type owns one typography for every field; the menu edits them all
  // together and the first field carries the displayed value.
  const noteFontName = drafts[0]?.fontName ?? "Segoe UI";
  const noteFontSize = drafts[0]?.fontSize ?? 13;

  function update(position: number, patch: Partial<FieldDraft>) {
    setDrafts((current) =>
      current.map((draft, at) => (at === position ? { ...draft, ...patch } : draft)),
    );
  }

  function applyFont(patch: { fontName?: string; fontSize?: number }) {
    setDrafts((current) => current.map((draft) => ({ ...draft, ...patch })));
    setError(null);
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
          fontName: noteFontName,
          fontSize: noteFontSize,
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
    setError(null);
  }

  function reorder(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= drafts.length) {
      return;
    }
    const next = [...drafts];
    const [item] = next.splice(from, 1);
    if (!item) {
      return;
    }
    next.splice(to, 0, item);
    setDrafts(next);
    // Keep "sort by this field" attached to the same field after the move.
    const sortDraft = drafts[sortIndex];
    if (sortDraft) {
      setSortIndex(Math.max(0, next.indexOf(sortDraft)));
    }
    setIndex(to);
    setConfirmDelete(false);
    setPrompt(null);
  }

  function endDrag() {
    setDragFrom(null);
    setDragOver(null);
  }

  function beginSplitDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    splitDragRef.current = {
      startX: event.clientX,
      origin: split,
      width: splitRef.current?.clientWidth ?? 0,
    };
  }

  function moveSplitDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = splitDragRef.current;
    if (!drag || drag.width === 0) {
      return;
    }
    const next = drag.origin + ((event.clientX - drag.startX) / drag.width) * 100;
    setSplit(Math.min(75, Math.max(20, next)));
  }

  function endSplitDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!splitDragRef.current) {
      return;
    }
    splitDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keySplit(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    const delta = event.key === "ArrowLeft" ? -4 : 4;
    setSplit((current) => Math.min(75, Math.max(20, current + delta)));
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
    const fieldsChanged =
      drafts.length !== noteType.fields.length ||
      sortIndex !== sortIndexFrom(noteType) ||
      drafts.some((draft, position) => {
        const original = noteType.fields[position];
        if (!original) {
          return true;
        }
        return (
          draft.name.trim() !== original.name ||
          (draft.description || "") !== (original.description ?? "") ||
          (draft.fontName || "Segoe UI") !==
            (original.font_name ?? "Segoe UI") ||
          draft.fontSize !== (original.font_size ?? 13) ||
          draft.htmlEditor !== original.html_editor ||
          draft.rtl !== original.rtl ||
          draft.collapsed !== original.collapsed ||
          draft.excludeFromSearch !== original.exclude_from_search
        );
      });
    const flagChanged = multipleCorrect !== noteType.allows_multiple_correct;
    setBusy(true);
    setError(null);
    try {
      let updated = noteType;
      if (fieldsChanged) {
        updated = await client.updateNoteTypeFields(noteType.note_type_id, {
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
      }
      if (flagChanged) {
        updated = await client.updateNoteTypeOptions(updated.note_type_id, {
          latex_header: updated.latex_header,
          latex_footer: updated.latex_footer,
          latex_svg: updated.latex_svg,
          allows_multiple_correct: multipleCorrect,
        });
      }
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
    <div
      className={styles.editor}
      onKeyDown={(event) => {
        if (isSaveShortcutEvent(event)) {
          event.preventDefault();
          event.stopPropagation();
          if (prompt || busy) {
            return;
          }
          void save();
          return;
        }
        if (isCloseShortcutEvent(event)) {
          event.preventDefault();
          event.stopPropagation();
          requestClose();
        }
      }}
    >
      <div className={styles.body}>
        <div
          className={styles.fieldsSplit}
          ref={splitRef}
          style={{ "--fields-split": `${split}%` } as CSSProperties}
        >
          <div className={styles.fieldsLeft}>
            <div className={styles.sectionHeader}>
              <div className={styles.menuWrap}>
                <button
                  className={styles.moreButton}
                  type="button"
                  aria-label="Field menu"
                  title="Field menu"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((current) => !current)}
                >
                  <MenuIcon />
                </button>
                {menuOpen ? (
                  <div
                    className={`${styles.menu} ${styles.menuLeft} ${styles.menuWide}`}
                    role="menu"
                    aria-label="Field menu"
                  >
                    <button
                      className={styles.menuItem}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={organize}
                      onClick={() => {
                        setOrganize((current) => !current);
                        setMenuOpen(false);
                      }}
                    >
                      <span className={styles.menuCheck}>{organize ? "✓" : ""}</span>
                      Organize fields
                      <span className={styles.menuValue}>
                        {organize ? "Yes" : "No"}
                      </span>
                    </button>
                    <div className={styles.menuSeparator} role="separator" />
                    <div className={styles.menuSection} role="presentation">
                      Note type styling
                    </div>
                    <label className={styles.menuField}>
                      <span>Font</span>
                      <select
                        value={noteFontName}
                        onChange={(event) => applyFont({ fontName: event.target.value })}
                      >
                        {FONT_CHOICES.includes(noteFontName) ? null : (
                          <option value={noteFontName}>{noteFontName}</option>
                        )}
                        {FONT_CHOICES.map((font) => (
                          <option key={font} value={font}>
                            {font}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={styles.menuField}>
                      <span>Size</span>
                      <NumberInput
                        min={6}
                        max={72}
                        value={noteFontSize}
                        fallback={13}
                        onChange={(value) => applyFont({ fontSize: value })}
                      />
                    </label>
                    <p className={styles.menuHint}>
                      Applies to every field in this note type and overrides the app
                      theme while editing notes.
                    </p>
                  </div>
                ) : null}
              </div>
              <h3 className={styles.paneTitle}>
                {noteType.name}&rsquo;s field list
              </h3>
              <span className={styles.sectionMeta}>
                {organize
                  ? "Drag a field to reorder it."
                  : `${drafts.length} field${drafts.length === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className={styles.listBox}>
            <ul className={styles.list} aria-label="Fields">
              {drafts.map((draft, at) => (
                <li
                  key={`${draft.originalName ?? "new"}-${at}`}
                  className={
                    dragOver === at && dragFrom !== null
                      ? styles.dropTarget
                      : undefined
                  }
                  draggable={organize}
                  onDragStart={(event) => {
                    if (!organize) {
                      event.preventDefault();
                      return;
                    }
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", String(at));
                    setDragFrom(at);
                  }}
                  onDragOver={(event) => {
                    if (dragFrom === null) {
                      return;
                    }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDragOver(at);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragFrom !== null) {
                      reorder(dragFrom, at);
                    }
                    endDrag();
                  }}
                  onDragEnd={endDrag}
                >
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
                    {organize ? (
                      <span className={styles.dragHandle} aria-hidden="true">
                        ⋮⋮
                      </span>
                    ) : null}
                    <span className={styles.ordinal}>{at + 1}:</span>
                    <span>{draft.name || "(unnamed)"}</span>
                  </button>
                </li>
              ))}
            </ul>
            </div>
          </div>

          <div
            className={styles.fieldsSplitter}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize field options"
            aria-valuemin={20}
            aria-valuemax={75}
            aria-valuenow={Math.round(split)}
            tabIndex={0}
            onPointerDown={beginSplitDrag}
            onPointerMove={moveSplitDrag}
            onPointerUp={endSplitDrag}
            onPointerCancel={endSplitDrag}
            onKeyDown={keySplit}
          />

          <div className={styles.fieldsRight}>
            {selected ? (
              <>
                <h3 className={`${styles.paneTitle} ${styles.settingsHeader}`}>
                  {selected.name || "(unnamed)"} field settings
                </h3>
                <fieldset className={styles.optionSet}>
                  <legend>Description</legend>
                  <textarea
                    className={styles.descriptionInput}
                    rows={3}
                    aria-label="Description"
                    value={selected.description}
                    placeholder={fieldDescription(selected.name)}
                    onChange={(event) =>
                      update(index, { description: event.target.value })
                    }
                  />
                </fieldset>
                <fieldset className={styles.optionSet}>
                  <legend>Options</legend>
                  <label className={styles.optionLine}>
                    <input
                      type="checkbox"
                      checked={sortIndex === index}
                      onChange={(event) =>
                        setSortIndex(event.target.checked ? index : 0)
                      }
                    />
                    <span>Sort by this field in browser</span>
                  </label>
                  <label className={styles.optionLine}>
                    <input
                      type="checkbox"
                      checked={selected.rtl}
                      onChange={(event) =>
                        update(index, { rtl: event.target.checked })
                      }
                    />
                    <span>Reverse text direction (RTL)</span>
                  </label>
                  <label className={styles.optionLine}>
                    <input
                      type="checkbox"
                      checked={selected.htmlEditor}
                      onChange={(event) =>
                        update(index, { htmlEditor: event.target.checked })
                      }
                    />
                    <span>HTML editor flag (legacy; fields use Markdown)</span>
                  </label>
                  <label className={styles.optionLine}>
                    <input
                      type="checkbox"
                      checked={selected.collapsed}
                      onChange={(event) =>
                        update(index, { collapsed: event.target.checked })
                      }
                    />
                    <span>Collapse by default</span>
                  </label>
                  <label className={styles.optionLine}>
                    <input
                      type="checkbox"
                      checked={selected.excludeFromSearch}
                      onChange={(event) =>
                        update(index, {
                          excludeFromSearch: event.target.checked,
                        })
                      }
                    />
                    <span>Exclude from unqualified searches (slower)</span>
                  </label>
                </fieldset>
                {noteType.kind === "multiple_choice" ? (
                  <fieldset className={styles.optionSet}>
                    <legend>Note type options</legend>
                    <label className={styles.optionLine}>
                      <input
                        type="checkbox"
                        checked={multipleCorrect}
                        onChange={(event) =>
                          setMultipleCorrect(event.target.checked)
                        }
                      />
                      <span>
                        Accepts multiple correct answers (Multiple Choice only)
                      </span>
                    </label>
                    <p className={styles.note}>
                      The single-answer default uses one radio group. A clone
                      with this option enabled uses independent radio toggles so
                      several choices can be marked.
                    </p>
                  </fieldset>
                ) : null}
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

        <p className={styles.note}>
          Editing a built-in note type copies it into your profile the first time,
          and your notes move with the copy. Renamed fields keep their content and
          update the templates.
        </p>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className={styles.footer}>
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
        <span className={styles.spacer} />
        <button className={styles.primary} type="button" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button>
        {showClose && onClose ? (
          <button className={styles.secondary} type="button" onClick={requestClose}>
            Cancel
          </button>
        ) : null}
      </div>
      {confirmClose && onClose ? (
        <ConfirmDialog
          confirmation={{
            title: "Discard unsaved field changes?",
            message: "The field list has changes that have not been saved.",
            confirmLabel: "Discard",
          }}
          busy={false}
          danger
          testIdPrefix="fields-discard"
          onCancel={() => setConfirmClose(false)}
          onConfirm={onClose}
        />
      ) : null}
    </div>
  );
}

function MenuIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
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

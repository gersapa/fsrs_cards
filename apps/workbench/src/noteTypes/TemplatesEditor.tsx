import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { useServices } from "../shell/PanelServicesContext";
import {
  clozeFieldNameOf,
  renderPreview,
  templateDraftRender,
  type TemplateDraft,
} from "./preview";
import styles from "./editors.module.css";

type Tab = "front" | "back" | "styling";
type PromptKind = "add" | "rename" | "reposition";

function draftsFrom(noteType: NoteTypeOut): TemplateDraft[] {
  return noteType.templates.map((template) => ({
    originalKey: template.key,
    key: template.key,
    name: template.name,
    question: String(template.render.question ?? ""),
    answer: String(template.render.answer ?? ""),
    requiresField: String(template.render.requires_field ?? ""),
    answerMode: template.render.answer_mode === "typed",
    kind: String(template.render.kind ?? "basic"),
  }));
}

/** Editable card templates shared by the Cards dialog and the Note Types panel. */
export function TemplatesEditor({
  noteType,
  sampleFields,
  onSaved,
  onClose,
  showClose = true,
}: {
  noteType: NoteTypeOut;
  sampleFields?: Record<string, string>;
  onSaved: (updated: NoteTypeOut) => Promise<void> | void;
  onClose?: () => void;
  showClose?: boolean;
}) {
  const { client } = useServices();
  const [drafts, setDrafts] = useState<TemplateDraft[]>(() => draftsFrom(noteType));
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<Tab>("front");
  const [side, setSide] = useState<"front" | "back">("front");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{ kind: PromptKind; value: string } | null>(
    null,
  );
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [insertFieldName, setInsertFieldName] = useState(
    noteType.fields[0]?.name ?? "",
  );

  useEffect(() => {
    setDrafts(draftsFrom(noteType));
    setIndex(0);
    setPrompt(null);
    setConfirmRemove(false);
    setOptionsOpen(false);
    setError(null);
    setTab("front");
    setSide("front");
    setInsertFieldName(noteType.fields[0]?.name ?? "");
  }, [noteType]);

  const selected = drafts[index];
  const clozeFieldName = clozeFieldNameOf(noteType);
  const previewFields = useMemo(
    () =>
      sampleFields ??
      Object.fromEntries(noteType.fields.map((field) => [field.name, field.name])),
    [noteType.fields, sampleFields],
  );
  const draftNoteType = useMemo<NoteTypeOut>(() => {
    return {
      ...noteType,
      templates: drafts.map((draft, at) => ({
        template_id: `draft-${at}`,
        key: draft.originalKey ?? draft.key ?? `draft_${at}`,
        name: draft.name,
        ordinal: at,
        render: templateDraftRender(draft, clozeFieldName),
      })),
    };
  }, [clozeFieldName, drafts, noteType]);
  const preview = useMemo(() => {
    const template = draftNoteType.templates[index];
    if (!template) {
      return { question: "", answer: "", options: [], correct: [] };
    }
    return renderPreview(
      draftNoteType,
      { key: "draft", label: "", templateKey: template.key, ordinal: 0 },
      previewFields,
      [],
    );
  }, [draftNoteType, index, previewFields]);

  function update(at: number, patch: Partial<TemplateDraft>) {
    setDrafts((current) =>
      current.map((draft, position) =>
        position === at ? { ...draft, ...patch } : draft,
      ),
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
      const source = selected;
      if (!source) {
        return;
      }
      setDrafts((current) => [
        ...current,
        {
          originalKey: null,
          key: null,
          name: value,
          question: source.question,
          answer: source.answer,
          requiresField: source.requiresField,
          answerMode: source.answerMode,
          kind: source.kind,
        },
      ]);
      setIndex(drafts.length);
    } else if (prompt.kind === "rename") {
      update(index, { name: value });
    } else {
      const target = Number(value) - 1;
      if (Number.isInteger(target) && target >= 0 && target < drafts.length) {
        setDrafts((current) => {
          const next = [...current];
          const [item] = next.splice(index, 1);
          if (item) {
            next.splice(target, 0, item);
          }
          return next;
        });
        setIndex(target);
      }
    }
    setPrompt(null);
    setError(null);
  }

  function removeSelected() {
    if (drafts.length <= 1) {
      return;
    }
    if (!confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    setDrafts((current) => current.filter((_draft, at) => at !== index));
    setIndex((current) => Math.max(0, Math.min(current, drafts.length - 2)));
    setConfirmRemove(false);
    setError(null);
  }

  function insertFieldToken() {
    if (!insertFieldName || !selected) {
      return;
    }
    const token = `{{${insertFieldName}}}`;
    if (tab === "front") {
      update(index, { question: `${selected.question}${token}` });
    } else if (tab === "back") {
      update(index, { answer: `${selected.answer}${token}` });
    }
  }

  async function save() {
    if (busy) {
      return;
    }
    const names = drafts.map((draft) => draft.name.trim().toLowerCase());
    if (drafts.some((draft) => !draft.name.trim())) {
      setError("Every card type needs a name.");
      return;
    }
    if (new Set(names).size !== names.length) {
      setError("Card type names must be unique.");
      return;
    }
    if (
      noteType.kind !== "cloze" &&
      drafts.some((draft) => !draft.question.trim())
    ) {
      setError("Every front template needs content.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateNoteTypeTemplates(noteType.note_type_id, {
        templates: drafts.map((draft) => ({
          name: draft.name.trim(),
          original_key: draft.originalKey,
          question: draft.kind === "cloze" ? null : draft.question,
          answer: draft.kind === "cloze" ? null : draft.answer,
          requires_field:
            draft.kind === "cloze" ? null : draft.requiresField || null,
          answer_mode:
            draft.kind === "basic" && draft.answerMode ? "typed" : null,
        })),
      });
      setDrafts(draftsFrom(updated));
      setIndex(0);
      await onSaved(updated);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save the card types.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.editor}>
      <div className={styles.body}>
        <div className={styles.optionsRow}>
          <label className={styles.inlineField}>
            <span>Template</span>
            <select
              aria-label="Template"
              value={index}
              onChange={(event) => {
                setIndex(Number(event.target.value));
                setConfirmRemove(false);
                setPrompt(null);
              }}
            >
              {drafts.map((draft, at) => (
                <option key={`${draft.originalKey ?? "new"}-${at}`} value={at}>
                  {at + 1}: {draft.name}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.menuWrap}>
            <button
              className={styles.secondary}
              type="button"
              aria-haspopup="menu"
              aria-expanded={optionsOpen}
              onClick={() => setOptionsOpen((current) => !current)}
            >
              Options ▾
            </button>
            {optionsOpen ? (
              <div className={styles.menu} role="menu" aria-label="Card type options">
                {[
                  {
                    label: "Add Card Type…",
                    disabled: noteType.kind === "cloze",
                    run: () =>
                      setPrompt({
                        kind: "add",
                        value: `${selected?.name ?? "Card"} 2`,
                      }),
                  },
                  {
                    label: "Rename Card Type…",
                    disabled: false,
                    run: () =>
                      setPrompt({ kind: "rename", value: selected?.name ?? "" }),
                  },
                  {
                    label: "Remove Card Type…",
                    disabled:
                      drafts.length <= 1 || noteType.kind === "cloze",
                    run: () => setConfirmRemove(true),
                  },
                  {
                    label: "Reposition Card Type…",
                    disabled: drafts.length <= 1,
                    run: () =>
                      setPrompt({
                        kind: "reposition",
                        value: String(index + 1),
                      }),
                  },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    className={styles.menuItem}
                    onClick={() => {
                      setOptionsOpen(false);
                      item.run();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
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
              type={prompt.kind === "reposition" ? "number" : "text"}
              aria-label={
                prompt.kind === "add"
                  ? "New card type name"
                  : prompt.kind === "rename"
                    ? "Rename card type"
                    : "Position"
              }
              min={prompt.kind === "reposition" ? 1 : undefined}
              max={prompt.kind === "reposition" ? drafts.length : undefined}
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
              {prompt.kind === "add"
                ? "Add card type"
                : prompt.kind === "rename"
                  ? "Rename card type"
                  : "Move"}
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

        <div className={styles.split}>
          <section className={styles.stack}>
            <div className={styles.tabs}>
              {(
                [
                  ["front", "Front Template"],
                  ["back", "Back Template"],
                  ["styling", "Styling"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  className={tab === value ? styles.tabActive : styles.tab}
                  type="button"
                  onClick={() => setTab(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {selected?.kind === "cloze" ? (
              <p className={styles.note}>
                Cloze templates render the field named “{clozeFieldName}”. Rename that
                field in Fields…; the template text is generated from it.
              </p>
            ) : tab === "styling" ? (
              <p className={styles.note}>
                Card styling comes from the workbench theme tokens. Per-note-type CSS
                is not stored in this library.
              </p>
            ) : (
              <>
                <div className={styles.toolbar}>
                  <select
                    aria-label="Insert field"
                    value={insertFieldName}
                    onChange={(event) => setInsertFieldName(event.target.value)}
                  >
                    {noteType.fields.map((field) => (
                      <option key={field.name} value={field.name}>
                        {field.name}
                      </option>
                    ))}
                  </select>
                  <button
                    className={styles.secondary}
                    type="button"
                    onClick={insertFieldToken}
                  >
                    Insert field
                  </button>
                </div>
                <textarea
                  className={styles.textarea}
                  aria-label={tab === "front" ? "Front template" : "Back template"}
                  value={tab === "front" ? selected?.question ?? "" : selected?.answer ?? ""}
                  onChange={(event) =>
                    update(
                      index,
                      tab === "front"
                        ? { question: event.target.value }
                        : { answer: event.target.value },
                    )
                  }
                />
              </>
            )}
          </section>
          <section className={styles.stack}>
            <div className={styles.optionsRow}>
              <label className={styles.optionLine}>
                <input
                  type="radio"
                  checked={side === "front"}
                  onChange={() => setSide("front")}
                />{" "}
                Front Preview
              </label>
              <label className={styles.optionLine}>
                <input
                  type="radio"
                  checked={side === "back"}
                  onChange={() => setSide("back")}
                />{" "}
                Back Preview
              </label>
            </div>
            <div className={styles.previewCard}>
              {side === "front" ? (
                <p className={styles.previewQuestion}>
                  {preview.question || (
                    <span className={styles.placeholder}>Empty front</span>
                  )}
                </p>
              ) : (
                <div className={styles.previewAnswer}>
                  <span className={styles.answerLabel}>Back</span>
                  <span>
                    {preview.answer || (
                      <span className={styles.placeholder}>Empty back</span>
                    )}
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>

        {selected && selected.kind !== "cloze" ? (
          <div className={styles.optionsRow}>
            <label className={styles.inlineField}>
              <span>Generate when</span>
              <select
                aria-label="Generate when"
                value={selected.requiresField}
                onChange={(event) =>
                  update(index, { requiresField: event.target.value })
                }
              >
                <option value="">Always</option>
                {noteType.fields.map((field) => (
                  <option key={field.name} value={field.name}>
                    Field “{field.name}” has text
                  </option>
                ))}
              </select>
            </label>
            {selected.kind === "basic" ? (
              <label className={styles.optionLine}>
                <input
                  type="checkbox"
                  checked={selected.answerMode}
                  onChange={(event) =>
                    update(index, { answerMode: event.target.checked })
                  }
                />{" "}
                Type the answer
              </label>
            ) : null}
          </div>
        ) : null}

        {confirmRemove && selected ? (
          <div className={styles.warning} role="alert">
            <p>
              Removing “{selected.name}” deletes its card from every note of this type.
              Review history is kept.
            </p>
            <div className={styles.optionsRow}>
              <button
                className={styles.danger}
                type="button"
                onClick={removeSelected}
              >
                Remove card type
              </button>
              <button
                className={styles.secondary}
                type="button"
                onClick={() => setConfirmRemove(false)}
              >
                Cancel
              </button>
            </div>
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

import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { useServices } from "../shell/PanelServicesContext";
import { isSaveShortcutEvent } from "../shell/saveShortcut";
import styles from "./editors.module.css";
import { isQuickAddCompatible } from "./quickAdd";

/** Note-type options: Fast Add availability and LaTeX settings. */
export function OptionsForm({
  noteType,
  onSaved,
  onClose,
  showClose = true,
}: {
  noteType: NoteTypeOut;
  onSaved: (updated: NoteTypeOut) => Promise<void> | void;
  onClose?: () => void;
  showClose?: boolean;
}) {
  const { client } = useServices();
  const [header, setHeader] = useState(noteType.latex_header ?? "");
  const [footer, setFooter] = useState(noteType.latex_footer ?? "");
  const [svg, setSvg] = useState(noteType.latex_svg);
  const [multipleCorrect, setMultipleCorrect] = useState(
    noteType.allows_multiple_correct,
  );
  const [quickAdd, setQuickAdd] = useState(noteType.quick_add);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHeader(noteType.latex_header ?? "");
    setFooter(noteType.latex_footer ?? "");
    setSvg(noteType.latex_svg);
    setMultipleCorrect(noteType.allows_multiple_correct);
    setQuickAdd(noteType.quick_add);
    setError(null);
  }, [noteType]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateNoteTypeOptions(noteType.note_type_id, {
        latex_header: header,
        latex_footer: footer,
        latex_svg: svg,
        allows_multiple_correct: multipleCorrect,
        quick_add: quickAdd,
      });
      await onSaved(updated);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the options.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.editor}
      onKeyDown={(event) => {
        if (!isSaveShortcutEvent(event)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (!busy) {
          void save();
        }
      }}
    >
      <div className={styles.body}>
        <div className={styles.latexBadge}>Fast Add</div>
        <label className={styles.optionLine}>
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
        <label className={styles.optionLine}>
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
            className={styles.textarea}
            aria-label="LaTeX header"
            value={header}
            onChange={(event) => setHeader(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Footer</span>
          <textarea
            className={`${styles.textarea} ${styles.shortTextarea}`}
            aria-label="LaTeX footer"
            value={footer}
            onChange={(event) => setFooter(event.target.value)}
          />
        </label>
        <p className={styles.note}>
          Cards do not render math yet; these values are stored for later.
        </p>
        {noteType.kind === "multiple_choice" ? (
          <label className={styles.optionLine}>
            <input
              type="checkbox"
              checked={multipleCorrect}
              onChange={(event) => setMultipleCorrect(event.target.checked)}
            />
            Accepts multiple correct answers (Multiple Choice only)
          </label>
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

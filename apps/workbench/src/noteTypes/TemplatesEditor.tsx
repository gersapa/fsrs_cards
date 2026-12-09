import type { NoteTypeOut } from "@fsrs-cards/api-client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useServices } from "../shell/PanelServicesContext";
import { ConfirmDialog } from "../shell/ConfirmDialog";
import { isCloseShortcutEvent, isSaveShortcutEvent } from "../shell/saveShortcut";
import { OcclusionCard } from "./OcclusionCard";
import { TemplateSegments } from "./TemplateSegments";
import {
  choiceSpecOf,
  clozeFieldNameOf,
  renderPreview,
  templateDraftRender,
  type TemplateDraft,
} from "./preview";
import { defaultCssFor, scopedCardCss } from "./defaultCardCss";
import { TemplateTokenLegend } from "./TemplateTokenLegend";
import styles from "./editors.module.css";

const TEMPLATE_TOKEN = /\{\{([^{}]+?)\}\}/g;
const SPECIAL_TOKENS = [
  "FrontSide",
  "Tags",
  "Type",
  "Deck",
  "Subdeck",
  "Card",
  "CardFlag",
  "CardID",
] as const;
const FILTER_TOKENS = [
  "text",
  "hint",
  "type",
  "type:nc",
  "type:ci",
  "furigana",
  "kana",
  "kanji",
] as const;
const MC_FACTORY_QUESTION = "{{front}}\n{{choices}}";
const MC_FACTORY_ANSWER_NO_SOURCE =
  "{{front}}\n{{choices}}\nCorrect answer(s): {{correct_answers}}\n{{explanation}}";
const MC_FACTORY_ANSWER = `${MC_FACTORY_ANSWER_NO_SOURCE}\n\n{{source}}`;

function templateTokens(source: string): string[] {
  return [...source.matchAll(TEMPLATE_TOKEN)].map((match) =>
    (match[1] ?? "").trim(),
  );
}

type Tab = "front" | "back" | "styling";
type PromptKind = "add" | "rename" | "reposition";
/** Which halves of the window are visible; the swap control cycles them. */
type PaneMode = "both" | "template" | "preview";

const PANE_MODE_LABEL: Record<PaneMode, string> = {
  both: "Both",
  template: "Template only",
  preview: "Preview only",
};

const SPLIT_MIN = 25;
const SPLIT_MAX = 75;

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
    css: String(template.render.css ?? ""),
    extraField:
      typeof template.render.extra_field === "string"
        ? template.render.extra_field
        : undefined,
    occlusionField:
      typeof template.render.field === "string" &&
      String(template.render.kind) === "image_occlusion"
        ? template.render.field
        : undefined,
    imageField:
      typeof template.render.image_field === "string"
        ? template.render.image_field
        : undefined,
    headerField:
      typeof template.render.header_field === "string"
        ? template.render.header_field
        : undefined,
    choiceFields: Array.isArray(template.render.choice_fields)
      ? template.render.choice_fields.map(String)
      : undefined,
    correctField:
      typeof template.render.correct_field === "string"
        ? template.render.correct_field
        : undefined,
  }));
}

/** Editable card templates shared by the Cards window and the Note Types panel. */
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
  const [paneMode, setPaneMode] = useState<PaneMode>("both");
  const [split, setSplit] = useState(55);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{ kind: PromptKind; value: string } | null>(
    null,
  );
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [cssAction, setCssAction] = useState<"customize" | "reset" | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [previewOptionsOpen, setPreviewOptionsOpen] = useState(false);
  const [fillEmptyFields, setFillEmptyFields] = useState(false);
  const [nightMode, setNightMode] = useState(false);
  const [mobileClass, setMobileClass] = useState(false);
  const [insertFieldName, setInsertFieldName] = useState(
    noteType.fields[0]?.name ?? "",
  );
  const [insertFilter, setInsertFilter] = useState("");
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const splitDraggingRef = useRef(false);

  useEffect(() => {
    setDrafts(draftsFrom(noteType));
    setIndex(0);
    setPrompt(null);
    setConfirmRemove(false);
    setCssAction(null);
    setOptionsOpen(false);
    setPreviewOptionsOpen(false);
    setError(null);
    setNotice(null);
    setTab("front");
    setSide("front");
    setPaneMode("both");
    setSplit(55);
    setInsertFieldName(noteType.fields[0]?.name ?? "");
    setInsertFilter("");
  }, [noteType]);

  const selected = drafts[index];
  const hasCss = (selected?.css ?? "").trim() !== "";
  const dirty = useMemo(
    () => JSON.stringify(drafts) !== JSON.stringify(draftsFrom(noteType)),
    [drafts, noteType],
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
  const clozeFieldName = clozeFieldNameOf(noteType);
  const previewFields = useMemo(() => {
    const base =
      sampleFields ??
      Object.fromEntries(noteType.fields.map((field) => [field.name, field.name]));
    if (!fillEmptyFields) {
      return base;
    }
    // Anki's "Fill Empty Fields" previews blanks as their field names.
    return Object.fromEntries(
      Object.entries(base).map(([name, value]) => [
        name,
        value.trim() === "" ? name : value,
      ]),
    );
  }, [fillEmptyFields, noteType.fields, sampleFields]);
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
    return renderPreview(
      draftNoteType,
      template
        ? {
            key: "draft",
            label: "",
            templateKey: template.key,
            ordinal: 0,
          }
        : undefined,
      previewFields,
      [],
    );
  }, [draftNoteType, index, previewFields]);
  const fieldBasedMc =
    noteType.kind === "multiple_choice" && choiceSpecOf(noteType) !== null;
  const frontChoiceRows = preview.choices.map((row) => ({
    ...row,
    isCorrect: undefined,
  }));
  const previewCss = useMemo(
    () =>
      scopedCardCss(selected?.css ?? "", selected?.kind, styles.previewScope),
    [selected?.css, selected?.kind],
  );

  const nextPaneMode: PaneMode =
    paneMode === "both" ? "preview" : paneMode === "preview" ? "template" : "both";

  function update(at: number, patch: Partial<TemplateDraft>) {
    setDrafts((current) =>
      current.map((draft, position) =>
        position === at ? { ...draft, ...patch } : draft,
      ),
    );
  }

  function customizeCss() {
    if (!selected) {
      return;
    }
    if (!hasCss) {
      update(index, { css: defaultCssFor(selected.kind) });
      return;
    }
    setCssAction("customize");
  }

  function resetCss() {
    if (!hasCss) {
      return;
    }
    setCssAction("reset");
  }

  function applyCssAction() {
    if (!selected || !cssAction) {
      return;
    }
    update(index, {
      css: cssAction === "customize" ? defaultCssFor(selected.kind) : "",
    });
    setCssAction(null);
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
          css: source.css,
          choiceFields: source.choiceFields
            ? [...source.choiceFields]
            : undefined,
          correctField: source.correctField,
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

  function restoreSelected() {
    if (!selected?.originalKey) {
      return;
    }
    const saved = noteType.templates.find(
      (template) => template.key === selected.originalKey,
    );
    if (!saved) {
      return;
    }
    update(index, {
      name: saved.name,
      question: String(saved.render.question ?? ""),
      answer: String(saved.render.answer ?? ""),
      requiresField: String(saved.render.requires_field ?? ""),
      answerMode: saved.render.answer_mode === "typed",
    });
    setNotice(`Restored “${saved.name}” to its saved template.`);
  }

  async function copyInfo() {
    const info = [
      `Note type: ${noteType.name}`,
      `Card type: ${selected?.name ?? ""}`,
      `Generate: ${
        selected?.requiresField
          ? `field “${selected.requiresField}” has text`
          : "always"
      }`,
      `Front: ${selected?.question ?? ""}`,
      `Back: ${selected?.answer ?? ""}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(info);
      setNotice("Card type info copied to the clipboard.");
    } catch {
      setError("Could not copy the card type info.");
    }
  }

  function insertFieldToken() {
    if (!insertFieldName || !selected) {
      return;
    }
    const name =
      tab === "front" && insertFieldName === "correct_answers"
        ? "choices"
        : insertFieldName;
    const wrapped = insertFilter ? `{{${insertFilter}:${name}}}` : null;
    const token = wrapped ?? `{{${name}}}`;
    if (tab === "front") {
      update(index, { question: `${selected.question}${token}` });
    } else if (tab === "back") {
      update(index, { answer: `${selected.answer}${token}` });
    }
  }

  function toggleGeneratedToken(name: string) {
    if (!selected || tab === "styling") {
      return;
    }
    if (tab === "front" && name === "correct_answers") {
      return;
    }
    const current = tab === "front" ? selected.question : selected.answer;
    const token = `{{${name}}}`;
    const next = templateTokens(current).includes(name)
      ? current.replace(
          new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, "g"),
          "",
        )
      : `${current}${token}`;
    update(
      index,
      tab === "front" ? { question: next } : { answer: next },
    );
  }

  function restoreFactoryTemplate() {
    if (!selected) {
      return;
    }
    const hasSource = noteType.fields.some((field) => field.name === "source");
    update(index, {
      question: MC_FACTORY_QUESTION,
      answer: hasSource ? MC_FACTORY_ANSWER : MC_FACTORY_ANSWER_NO_SOURCE,
    });
    setNotice("Restored the factory Multiple Choice template.");
  }

  function beginSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    splitDraggingRef.current = true;
  }

  function moveSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = workspaceRef.current?.getBoundingClientRect();
    if (!splitDraggingRef.current || !rect || rect.width === 0) {
      return;
    }
    const percent = ((event.clientX - rect.left) / rect.width) * 100;
    setSplit(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent)));
  }

  function endSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    splitDraggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keySplitResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = split - 5;
    } else if (event.key === "ArrowRight") {
      next = split + 5;
    } else if (event.key === "Home") {
      next = SPLIT_MIN;
    } else if (event.key === "End") {
      next = SPLIT_MAX;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    setSplit(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, next)));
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
      noteType.kind !== "image_occlusion" &&
      drafts.some((draft) => !draft.question.trim())
    ) {
      setError("Every front template needs content.");
      return;
    }
    for (const draft of drafts) {
      if (draft.kind !== "multiple_choice" || !fieldBasedMc) {
        continue;
      }
      const frontTokens = templateTokens(draft.question);
      if (frontTokens.includes("correct_answers")) {
        setError("The front template cannot use {{correct_answers}}.");
        return;
      }
      for (const source of [draft.question, draft.answer]) {
        const tokens = templateTokens(source);
        for (const virtual of ["choices", "correct_answers"]) {
          if (tokens.filter((token) => token === virtual).length > 1) {
            setError(`The template may use {{${virtual}}} only once.`);
            return;
          }
        }
      }
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await client.updateNoteTypeTemplates(noteType.note_type_id, {
        templates: drafts.map((draft) => ({
          name: draft.name.trim(),
          original_key: draft.originalKey,
          question:
            draft.kind === "cloze" || draft.kind === "image_occlusion"
              ? null
              : draft.question,
          answer:
            draft.kind === "cloze" || draft.kind === "image_occlusion"
              ? null
              : draft.answer,
          requires_field:
            draft.kind === "cloze" || draft.kind === "image_occlusion"
              ? null
              : draft.requiresField || null,
          answer_mode:
            draft.kind === "basic" && draft.answerMode ? "typed" : null,
          css: draft.css,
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

  const swapButton = (
    <button
      className={styles.swapButton}
      type="button"
      aria-label="Toggle preview layout"
      title={`Layout: ${PANE_MODE_LABEL[paneMode]} — click for ${
        PANE_MODE_LABEL[nextPaneMode]
      }`}
      onClick={() => setPaneMode(nextPaneMode)}
    >
      <SwapIcon />
    </button>
  );

  const menuButton = (
    <div className={styles.menuWrap}>
      <button
        className={styles.moreButton}
        type="button"
        aria-label="Card type options"
        title="Card type options"
        aria-haspopup="menu"
        aria-expanded={optionsOpen}
        onClick={() => setOptionsOpen((current) => !current)}
      >
        <MenuIcon />
      </button>
      {optionsOpen ? (
        <div className={`${styles.menu} ${styles.menuLeft}`} role="menu" aria-label="Card type options">
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            disabled={!selected?.originalKey}
            onClick={() => {
              setOptionsOpen(false);
              restoreSelected();
            }}
          >
            Restore to Default
          </button>
          {fieldBasedMc ? (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => {
                setOptionsOpen(false);
                restoreFactoryTemplate();
              }}
            >
              Restore Factory Template
            </button>
          ) : null}
          <div className={styles.menuSeparator} role="separator" />
          {[
            {
              label: "Add Card Type…",
              disabled:
                noteType.kind === "cloze" ||
                noteType.kind === "image_occlusion",
              run: () =>
                setPrompt({
                  kind: "add",
                  value: `${selected?.name ?? "Card"} 2`,
                }),
            },
            {
              label: "Rename Card Type…",
              disabled: false,
              run: () => setPrompt({ kind: "rename", value: selected?.name ?? "" }),
            },
            {
              label: "Remove Card Type…",
              disabled:
                drafts.length <= 1 ||
                noteType.kind === "cloze" ||
                noteType.kind === "image_occlusion",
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
          <div className={styles.menuSeparator} role="separator" />
          <button
            type="button"
            role="menuitem"
            disabled
            title="Deck-specific template overrides are not implemented yet"
            className={styles.menuItem}
          >
            Deck Override…(off)
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            onClick={() => {
              setOptionsOpen(false);
              void copyInfo();
            }}
          >
            Copy Info to Clipboard
          </button>
          <button
            type="button"
            role="menuitem"
            disabled
            title="Browser appearance settings are not implemented yet"
            className={styles.menuItem}
          >
            Browser Appearance…
          </button>
        </div>
      ) : null}
    </div>
  );

  const templatePane = (
    <section
      className={styles.pane}
      style={paneMode === "both" ? { flex: `0 0 ${split}%` } : undefined}
      aria-label="Template"
    >
      <p className={styles.paneTitle}>Template</p>
      <div className={styles.paneHeader}>
        {paneMode !== "preview" ? (
          <>
            {menuButton}
            {swapButton}
          </>
        ) : null}
        <div className={styles.tabs} role="tablist" aria-label="Template editor">
          {(
            [
              ["front", "Front"],
              ["back", "Back"],
              ["styling", "Styling"],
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
        <TemplateTokenLegend />
        {selected?.kind !== "cloze" &&
        selected?.kind !== "image_occlusion" &&
        tab !== "styling" ? (
          <div className={styles.insertTools}>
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
              {fieldBasedMc ? (
                <option value="choices">choices (generated)</option>
              ) : null}
              {fieldBasedMc && tab === "back" ? (
                <option value="correct_answers">
                  correct_answers (generated)
                </option>
              ) : null}
              <optgroup label="Special fields">
                {SPECIAL_TOKENS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </optgroup>
            </select>
            <select
              aria-label="Insert filter"
              title="Wrap the inserted field in an Anki template filter"
              value={insertFilter}
              onChange={(event) => setInsertFilter(event.target.value)}
            >
              <option value="">No filter</option>
              {FILTER_TOKENS.map((name) => (
                <option key={name} value={name}>
                  {name}:
                </option>
              ))}
            </select>
            <button
              className={styles.insButton}
              type="button"
              aria-label="Insert field"
              title="Insert the selected field into the template"
              onClick={insertFieldToken}
            >
              <PlusIcon />
            </button>
          </div>
        ) : null}
      </div>
      {tab === "styling" ? (
        <>
          <textarea
            className={styles.codeInput}
            aria-label="Template CSS"
            placeholder={".card { font-family: Georgia; font-size: 18px; }"}
            value={selected?.css ?? ""}
            onChange={(event) => update(index, { css: event.target.value })}
          />
          <div className={styles.cssActions}>
            <button
              className={styles.secondary}
              type="button"
              onClick={customizeCss}
            >
              {hasCss
                ? "Replace with default styles"
                : "Customize default styles"}
            </button>
            <button
              className={styles.secondary}
              type="button"
              onClick={resetCss}
              disabled={!hasCss}
            >
              Reset CSS
            </button>
          </div>
          <p className={styles.note}>
            The app default stylesheet applies to every card.{" "}
            {hasCss
              ? "Your CSS is applied after it, so equal-specificity rules here override it. Reset removes your CSS."
              : "Customize copies it here so you can edit it."}{" "}
            Multiple Choice choices inherit the card font; target <code>ul</code>{" "}
            or <code>label</code> to adapt their font or layout.
            {selected?.kind === "image_occlusion"
              ? " The default includes Image Occlusion layout styling."
              : ""}
          </p>
          <details className={styles.cssDefault}>
            <summary>App default CSS (read-only)</summary>
            <textarea
              className={styles.codeInput}
              aria-label="App default CSS"
              data-testid="default-card-css"
              readOnly
              value={defaultCssFor(selected?.kind)}
            />
          </details>
        </>
      ) : selected?.kind === "image_occlusion" ? (
        <p className={styles.note}>
          Image Occlusion templates render the image and its mask document. Author
          those in the note editor; rename the occlusion, image, header, or Back
          Extra fields in Fields….
        </p>
      ) : selected?.kind === "cloze" ? (
        <p className={styles.note}>
          Cloze templates render the field named “{clozeFieldName}”.
          {selected.extraField
            ? ` The answer also appends “${selected.extraField}” when it has text.`
            : ""}{" "}
          Rename that field in Fields…; the template text is generated from it.
        </p>
      ) : (
        <>
          <textarea
            className={styles.codeInput}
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
          {fieldBasedMc ? (
            <div
              className={styles.generatedChips}
              aria-label="Generated fields"
              data-testid="generated-tokens"
            >
              <span className={styles.generatedLabel}>Generated</span>
              {[
                { name: "choices", label: "{{choices}}" },
                ...(tab === "back"
                  ? [{ name: "correct_answers", label: "{{correct_answers}}" }]
                  : []),
              ].map((token) => {
                const active = templateTokens(
                  tab === "front"
                    ? selected?.question ?? ""
                    : selected?.answer ?? "",
                ).includes(token.name);
                return (
                  <button
                    key={token.name}
                    type="button"
                    className={
                      active ? styles.generatedChipActive : styles.generatedChip
                    }
                    aria-pressed={active}
                    title={
                      active
                        ? `Remove ${token.label} from this template`
                        : `Insert ${token.label} into this template`
                    }
                    onClick={() => toggleGeneratedToken(token.name)}
                  >
                    {token.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </>
      )}
    </section>
  );

  const previewPane = (
    <section className={styles.pane} aria-label="Preview">
      <p className={styles.paneTitle}>Preview</p>
      <div className={styles.paneHeader}>
        {paneMode === "preview" ? (
          <>
            {menuButton}
            {swapButton}
          </>
        ) : null}
        <div className={styles.tabs} role="tablist" aria-label="Preview">
          <button
            className={side === "front" ? styles.tabActive : styles.tab}
            type="button"
            role="tab"
            aria-selected={side === "front"}
            onClick={() => setSide("front")}
          >
            Front
          </button>
          <button
            className={side === "back" ? styles.tabActive : styles.tab}
            type="button"
            role="tab"
            aria-selected={side === "back"}
            onClick={() => setSide("back")}
          >
            Back
          </button>
        </div>
        <div className={styles.previewTools}>
          <div className={styles.menuWrap}>
            <button
              className={styles.moreButton}
              type="button"
              aria-label="Preview options"
              title="Preview options"
              aria-haspopup="menu"
              aria-expanded={previewOptionsOpen}
              onClick={() => setPreviewOptionsOpen((current) => !current)}
            >
              ⋯
            </button>
            {previewOptionsOpen ? (
              <div
                className={styles.menu}
                role="menu"
                aria-label="Preview options"
              >
                {(
                  [
                    ["Fill Empty Fields", fillEmptyFields, setFillEmptyFields],
                    ["Night Mode", nightMode, setNightMode],
                    ["Add Mobile Class", mobileClass, setMobileClass],
                  ] as const
                ).map(([label, checked, setChecked]) => (
                  <button
                    key={label}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    className={styles.menuItem}
                    onClick={() => setChecked(!checked)}
                  >
                    <span className={styles.menuCheck} aria-hidden="true">
                      {checked ? "✓" : ""}
                    </span>
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <div
        className={`${styles.previewCard} ${styles.previewScope} ${
          nightMode ? styles.previewNight : ""
        }`}
        data-night-mode={nightMode ? "true" : undefined}
      >
        <style>{previewCss}</style>
        <div className={mobileClass ? styles.previewMobile : undefined}>
          <div className="card">
            {preview.occlusion ? (
              <div className={styles.previewQuestion}>
                <OcclusionCard
                  content={preview.occlusion}
                  revealed={side === "back"}
                  controls={false}
                />
              </div>
            ) : side === "front" ? (
              preview.front.length ? (
                <div className={styles.previewQuestion}>
                  <TemplateSegments
                    segments={preview.front}
                    choices={frontChoiceRows}
                    mode="static"
                  />
                </div>
              ) : (
                <p className={styles.previewQuestion}>
                  <span className={styles.placeholder}>Empty front</span>
                </p>
              )
            ) : (
              <div className={styles.previewAnswer}>
                {preview.back.length ? (
                  <TemplateSegments
                    segments={preview.back}
                    choices={preview.choices}
                    mode="static"
                    correctAnswers={preview.correctAnswersText}
                  />
                ) : (
                  <span className={styles.placeholder}>Empty back</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );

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
            onChange={(event) => setPrompt({ ...prompt, value: event.target.value })}
          />
          <button className={styles.primary} type="submit" disabled={!prompt.value.trim()}>
            {prompt.kind === "add"
              ? "Add card type"
              : prompt.kind === "rename"
                ? "Rename card type"
                : "Move"}
          </button>
          <button className={styles.secondary} type="button" onClick={() => setPrompt(null)}>
            Cancel
          </button>
        </form>
      ) : null}

      {confirmRemove && selected ? (
        <div className={styles.warning} role="alert">
          <p>
            Removing “{selected.name}” deletes its card from every note of this type.
            Review history is kept.
          </p>
          <div className={styles.optionsRow}>
            <button className={styles.danger} type="button" onClick={removeSelected}>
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

      <div className={styles.workspace} ref={workspaceRef}>
        {paneMode !== "preview" ? templatePane : null}
        {paneMode === "both" ? (
          <div
            className={styles.splitter}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize template and preview"
            aria-valuemin={SPLIT_MIN}
            aria-valuemax={SPLIT_MAX}
            aria-valuenow={Math.round(split)}
            tabIndex={0}
            onPointerDown={beginSplitResize}
            onPointerMove={moveSplitResize}
            onPointerUp={endSplitResize}
            onPointerCancel={endSplitResize}
            onKeyDown={keySplitResize}
          />
        ) : null}
        {paneMode !== "template" ? previewPane : null}
      </div>

      <div className={styles.footerBar}>
        <label className={styles.inlineField}>
          <span>Card type</span>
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
        {selected &&
        selected.kind !== "cloze" &&
        selected.kind !== "image_occlusion" ? (
          <label className={styles.inlineField}>
            <span>Generate</span>
            <select
              aria-label="Generate"
              value={selected.requiresField}
              onChange={(event) =>
                update(index, { requiresField: event.target.value })
              }
            >
              <option value="">Always</option>
              {noteType.fields.map((field) => (
                <option key={field.name} value={field.name}>
                  {field.name}: has text
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {selected?.kind === "basic" ? (
          <div className={styles.inlineField}>
            <span>Type the answer</span>
            <div
              className={styles.segmented}
              role="group"
              aria-label="Type the answer"
            >
              <button
                className={
                  selected.answerMode ? styles.segmentActive : styles.segment
                }
                type="button"
                aria-pressed={selected.answerMode}
                onClick={() => update(index, { answerMode: true })}
              >
                Yes
              </button>
              <button
                className={
                  selected.answerMode ? styles.segment : styles.segmentActive
                }
                type="button"
                aria-pressed={!selected.answerMode}
                onClick={() => update(index, { answerMode: false })}
              >
                No
              </button>
            </div>
          </div>
        ) : null}
        <span className={styles.spacer} />
        {notice ? <span className={styles.statusText}>{notice}</span> : null}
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
            title: "Discard unsaved template changes?",
            message: "The templates have changes that have not been saved.",
            confirmLabel: "Discard",
          }}
          busy={false}
          danger
          testIdPrefix="templates-discard"
          onCancel={() => setConfirmClose(false)}
          onConfirm={onClose}
        />
      ) : null}
      {cssAction ? (
        <ConfirmDialog
          confirmation={
            cssAction === "customize"
              ? {
                  title: "Replace template CSS?",
                  message:
                    "The CSS in the editor will be replaced by the app default stylesheet. Nothing is saved until you click Save.",
                  confirmLabel: "Replace with default",
                }
              : {
                  title: "Reset template CSS?",
                  message:
                    "The CSS in the editor will be cleared and the card type will use the app default stylesheet only. Nothing is saved until you click Save.",
                  confirmLabel: "Reset CSS",
                }
          }
          busy={false}
          danger={cssAction === "reset"}
          testIdPrefix={
            cssAction === "customize" ? "css-customize" : "css-reset"
          }
          onCancel={() => setCssAction(null)}
          onConfirm={applyCssAction}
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

function PlusIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 5v14M5 12h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SwapIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 8h13m0 0-3-3m3 3-3 3M20 16H7m0 0 3-3m-3 3 3 3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

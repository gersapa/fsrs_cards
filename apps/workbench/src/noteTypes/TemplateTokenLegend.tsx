import { useEffect, useId, useRef, useState } from "react";

import styles from "./TemplateTokenLegend.module.css";

/**
 * Click-to-open legend for the template insert toolbar. It lists every token
 * the renderer accepts so authors do not have to leave the Cards window.
 * Hovering is deliberately not used: the popover scrolls, and a pointer path
 * that passes over the scrollbar would close a hover panel.
 */
export function TemplateTokenLegend() {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const owner = wrapRef.current?.ownerDocument ?? document;
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || !wrapRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    owner.addEventListener("pointerdown", closeOnOutside);
    owner.addEventListener("keydown", closeOnEscape);
    return () => {
      owner.removeEventListener("pointerdown", closeOnOutside);
      owner.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        className={styles.mark}
        type="button"
        aria-label="Template field legend"
        aria-describedby={open ? tooltipId : undefined}
        aria-expanded={open}
        title="Template fields and filters"
        onClick={() => setOpen((current) => !current)}
      >
        ?
      </button>
      {open ? (
        <div
          id={tooltipId}
          className={styles.popover}
          role="tooltip"
          aria-label="Template field legend"
        >
          <p className={styles.title}>Template tokens</p>

          <p className={styles.section}>Fields</p>
          <dl className={styles.list}>
            <dt>
              <code>{"{{Field}}"}</code>
            </dt>
            <dd>Any field of this note type, inserted by name.</dd>
          </dl>

          <p className={styles.section}>Special fields</p>
          <dl className={styles.list}>
            <dt>
              <code>{"{{FrontSide}}"}</code>
            </dt>
            <dd>The fully rendered front. Back templates only.</dd>
            <dt>
              <code>{"{{Tags}}"}</code>
            </dt>
            <dd>The note's tags, separated by spaces.</dd>
            <dt>
              <code>{"{{Type}}"}</code>
            </dt>
            <dd>The note type's name.</dd>
            <dt>
              <code>{"{{Deck}}"}</code>
            </dt>
            <dd>The full deck path, for example Parent::Child.</dd>
            <dt>
              <code>{"{{Subdeck}}"}</code>
            </dt>
            <dd>The last deck-path component.</dd>
            <dt>
              <code>{"{{Card}}"}</code>
            </dt>
            <dd>The card type's name, for example Forward.</dd>
            <dt>
              <code>{"{{CardFlag}}"}</code>
            </dt>
            <dd>
              <code>flag0</code> for no flag, otherwise <code>flag1</code>…<code>flag7</code>.
            </dd>
            <dt>
              <code>{"{{CardID}}"}</code>
            </dt>
            <dd>The card's id.</dd>
          </dl>

          <p className={styles.section}>Conditionals</p>
          <dl className={styles.list}>
            <dt>
              <code>{"{{#Field}}…{{/Field}}"}</code>
            </dt>
            <dd>Shown only when the field has text.</dd>
            <dt>
              <code>{"{{^Field}}…{{/Field}}"}</code>
            </dt>
            <dd>Shown only when the field is empty.</dd>
          </dl>

          <p className={styles.section}>Filters</p>
          <dl className={styles.list}>
            <dt>
              <code>{"{{text:Field}}"}</code>
            </dt>
            <dd>Strips HTML, for links.</dd>
            <dt>
              <code>{"{{hint:Field}}"}</code>
            </dt>
            <dd>Hides the field behind a Show hint link.</dd>
            <dt>
              <code>{"{{type:Field}}"}</code>
            </dt>
            <dd>Typed-answer box; one per card.</dd>
            <dt>
              <code>{"{{type:nc:Field}}"}</code>
            </dt>
            <dd>Typed answer, ignoring accents.</dd>
            <dt>
              <code>{"{{type:ci:Field}}"}</code>
            </dt>
            <dd>Typed answer, ignoring case.</dd>
            <dt>
              <code>{"{{furigana:Field}}"}</code>
            </dt>
            <dd>Renders Text[Reading] as ruby.</dd>
            <dt>
              <code>{"{{kana:Field}}"}</code>
            </dt>
            <dd>Shows only the reading.</dd>
            <dt>
              <code>{"{{kanji:Field}}"}</code>
            </dt>
            <dd>Shows only the base text.</dd>
            <dt>
              <code>{"{{tag:Prefix}}"}</code>
            </dt>
            <dd>
              The value of the first tag under Prefix, with hyphens as spaces
              and the first letter capitalized.
            </dd>
          </dl>

          <p className={styles.section}>Multiple Choice</p>
          <p className={styles.footnote}>
            <code>{"{{choices}}"}</code> is the choice list and{" "}
            <code>{"{{correct_answers}}"}</code> the correct letters; the second
            is back-only.
          </p>
          <p className={styles.footnote}>
            TTS (<code>{"{{tts}}"}</code>) and <code>{"{{cloze:…}}"}</code> are
            not supported; use the Cloze note type for cloze cards.
          </p>
        </div>
      ) : null}
    </div>
  );
}

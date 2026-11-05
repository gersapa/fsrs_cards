import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  previewCards,
  renderPreview,
  type PreviewContent,
} from "../../noteTypes/preview";
import { scopedCss } from "../../noteTypes/scopedCss";
import { TemplateSegments } from "../../noteTypes/TemplateSegments";
import type { QuickResult } from "./quickSearchResults";
import styles from "./QuickSearchPanel.module.css";

function noteTypeFor(
  result: QuickResult,
  noteTypes: Map<string, NoteTypeOut>,
): NoteTypeOut | undefined {
  const key =
    result.kind === "card" ? result.row.note_type : result.hit.note_type;
  return noteTypes.get(key);
}

function fieldsFor(result: QuickResult): Record<string, string> {
  return result.kind === "card" ? result.row.fields : result.hit.fields;
}

export function QuickSearchPreview({
  result,
  anchor,
  width,
  noteTypes,
}: {
  result: QuickResult;
  anchor: DOMRect;
  width: number;
  noteTypes: Map<string, NoteTypeOut>;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
  const previewWidth = Math.max(0, Math.min(width, anchor.width));
  const rawId = useMemo(() => `qs-${Math.random().toString(36).slice(2)}`, []);
  const scopeClass = `qs-preview-${rawId}`;
  const noteType = noteTypeFor(result, noteTypes);
  const fields = fieldsFor(result);

  const preview = useMemo<PreviewContent | null>(() => {
    if (!noteType) {
      return null;
    }
    const cards = previewCards(noteType, fields);
    const selected =
      result.kind === "card"
        ? (cards.find(
            (card) =>
              card.templateKey === result.row.template &&
              card.ordinal === result.row.template_ordinal,
          ) ?? cards[0])
        : cards[0];
    if (!selected) {
      return null;
    }
    return renderPreview(noteType, selected, fields, []);
  }, [fields, noteType, result]);

  const previewCss = useMemo(() => {
    if (!noteType) {
      return "";
    }
    const key = result.kind === "card" ? result.row.template : undefined;
    const template =
      noteType.templates.find((candidate) => candidate.key === key) ??
      noteType.templates[0];
    const css = template?.render?.css;
    if (typeof css !== "string" || css.trim() === "") {
      return "";
    }
    try {
      return scopedCss(css, `.${scopeClass}`);
    } catch {
      return "";
    }
  }, [noteType, result, scopeClass]);

  useLayoutEffect(() => {
    const place = () => {
      const target = layerRef.current;
      const height = target?.offsetHeight ?? 260;
      const margin = 8;
      // The result row spans the search box's width, so its right edge is the
      // results edge. Hug it: the thumbnail overlays the rows rather than
      // opening beside them.
      const left = anchor.right - previewWidth;
      const top = Math.min(
        Math.max(margin, anchor.top),
        Math.max(margin, window.innerHeight - height - margin),
      );
      setPosition({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, previewWidth, preview]);

  const frontChoices = (preview?.choices ?? []).map((choice) => ({
    ...choice,
    isCorrect: undefined,
  }));

  return createPortal(
    <>
      {previewCss ? <style>{previewCss}</style> : null}
      <div
        ref={layerRef}
        className={`${styles.preview} card ${scopeClass}`}
        style={{
          width: previewWidth,
          ...(position ? { top: position.top, left: position.left } : {}),
        }}
        role="tooltip"
        data-testid="quick-search-preview"
      >
        {preview ? (
          <TemplateSegments
            segments={preview.front}
            choices={frontChoices}
            mode="static"
          />
        ) : (
          <p className={styles.previewFallback}>{result.primary}</p>
        )}
      </div>
    </>,
    document.body,
  );
}

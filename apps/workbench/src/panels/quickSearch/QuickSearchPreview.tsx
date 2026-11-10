import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  cardCssFor,
  previewCards,
  previewForRow,
  renderPreview,
  type PreviewContent,
} from "../../noteTypes/preview";
import { OcclusionCard } from "../../noteTypes/OcclusionCard";
import { TemplateSegments } from "../../noteTypes/TemplateSegments";
import { ownerWindowOf, portalTargetOf } from "../../shell/portalTarget";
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

export function QuickSearchPreview({
  result,
  anchor,
  width,
  noteTypes,
  container,
}: {
  result: QuickResult;
  anchor: DOMRect;
  width: number;
  noteTypes: Map<string, NoteTypeOut>;
  container: HTMLElement | null;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
  const previewWidth = Math.max(0, Math.min(width, anchor.width));
  const rawId = useMemo(() => `qs-${Math.random().toString(36).slice(2)}`, []);
  const scopeClass = `qs-preview-${rawId}`;
  const noteType = noteTypeFor(result, noteTypes);

  const preview = useMemo<PreviewContent | null>(() => {
    if (!noteType) {
      return null;
    }
    if (result.kind === "card") {
      return previewForRow(noteType, result.row);
    }
    const selected = previewCards(noteType, result.hit.fields)[0];
    return selected
      ? renderPreview(noteType, selected, result.hit.fields, [])
      : null;
  }, [noteType, result]);

  const previewCss = useMemo(() => {
    if (!noteType) {
      return "";
    }
    const key =
      result.kind === "card"
        ? result.row.template
        : noteType.templates[0]?.key ?? "";
    return cardCssFor(noteType, key, scopeClass);
  }, [noteType, result, scopeClass]);

  useLayoutEffect(() => {
    const win = ownerWindowOf(container);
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
        Math.max(margin, win.innerHeight - height - margin),
      );
      setPosition({ top, left });
    };
    place();
    win.addEventListener("resize", place);
    return () => win.removeEventListener("resize", place);
  }, [anchor, container, previewWidth, preview]);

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
          preview.occlusion ? (
            <OcclusionCard
              content={preview.occlusion}
              revealed={false}
              controls={false}
            />
          ) : (
            <TemplateSegments
              segments={preview.front}
              choices={frontChoices}
              mode="static"
            />
          )
        ) : (
          <p className={styles.previewFallback}>{result.primary}</p>
        )}
      </div>
    </>,
    portalTargetOf(container),
  );
}

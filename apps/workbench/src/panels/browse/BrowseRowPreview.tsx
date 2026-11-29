import type { BrowserRowOut, NoteTypeOut } from "@fsrs-cards/api-client";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { fieldDisplayText } from "../../noteTypes/fieldText";
import { cardCssFor, previewForRow } from "../../noteTypes/preview";
import { OcclusionCard } from "../../noteTypes/OcclusionCard";
import { TemplateSegments } from "../../noteTypes/TemplateSegments";
import { DeckPathBreadcrumb } from "../../shell/DeckPathBreadcrumb";
import { ownerWindowOf, portalTargetOf } from "../../shell/portalTarget";
import {
  isHoverPreviewOwner,
  subscribeHoverPreviewOwner,
  type HoverPreviewOwner,
} from "../../shell/hoverPreviewOwner";
import styles from "./BrowsePanel.module.css";
import {
  PREVIEW_ASPECT_RATIO,
  PREVIEW_VIEWPORT_MARGIN,
  placePreview,
  previewFrameHeight,
  previewWidthFor,
  type PreviewPlacementResult,
  type PreviewPoint,
} from "../../shell/previewPosition";

const VIRTUAL_WIDTH = 600;
/** The frame's 8px padding and 1px border on each side. */
const FRAME_INSET_X = 8;
const FRAME_BORDER_X = 1;
const FRAME_VERTICAL_INSET = 2 * (FRAME_INSET_X + FRAME_BORDER_X);
/** Space between the deck breadcrumb and the card, matching the frame's gap. */
const DECK_GAP = 6;

/**
 * A tiny, scaled replica of the review show-answer face over a Browser row.
 * The deck breadcrumb stays at UI size; the card itself is rendered at a
 * virtual width and CSS-scaled down so wrapping and template CSS match Review.
 * The frame is anchored to the pointer (right, then below, then left) and
 * shrinks to the card content, capped at a 4:3 frame; taller content is
 * clipped at the bottom.
 */
export function BrowseRowPreview({
  row,
  pointer,
  owner,
  dismissed,
  noteTypes,
  container,
}: {
  row: BrowserRowOut;
  pointer: PreviewPoint;
  owner: HoverPreviewOwner;
  /** Hidden for one painted frame before the panel removes the portal. */
  dismissed: boolean;
  noteTypes: NoteTypeOut[];
  container: HTMLElement | null;
}) {
  const [owned, setOwned] = useState(() => isHoverPreviewOwner(owner));
  useLayoutEffect(() => {
    const sync = () => setOwned(isHoverPreviewOwner(owner));
    sync();
    return subscribeHoverPreviewOwner(sync);
  }, [owner]);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const deckRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState(() => {
    const win = ownerWindowOf(container);
    return { width: win.innerWidth, height: win.innerHeight };
  });
  const [naturalHeight, setNaturalHeight] = useState<number | null>(null);
  const [placement, setPlacement] =
    useState<PreviewPlacementResult | null>(null);
  const rawId = useMemo(
    () => Math.random().toString(36).slice(2),
    [],
  );
  const scopeClass = `browse-preview-${rawId}`;
  const noteType = useMemo(
    () => noteTypes.find((candidate) => candidate.key === row.note_type),
    [noteTypes, row.note_type],
  );
  const preview = useMemo(
    () => previewForRow(noteType, row),
    [noteType, row],
  );
  const previewCss = useMemo(
    () => cardCssFor(noteType, row.template, scopeClass),
    [noteType, row.template, scopeClass],
  );
  const width = previewWidthFor(viewport.width);
  const height = Math.max(
    1,
    Math.min(
      naturalHeight === null
        ? Math.round(width * PREVIEW_ASPECT_RATIO)
        : previewFrameHeight(naturalHeight, width),
      viewport.height - 2 * PREVIEW_VIEWPORT_MARGIN,
    ),
  );
  const scale =
    Math.max(1, width - 2 * FRAME_INSET_X - 2 * FRAME_BORDER_X) /
    VIRTUAL_WIDTH;

  useEffect(() => {
    const win = ownerWindowOf(container);
    const sync = () =>
      setViewport({ width: win.innerWidth, height: win.innerHeight });
    sync();
    win.addEventListener("resize", sync);
    return () => win.removeEventListener("resize", sync);
  }, [container]);

  /**
   * Measure the unscaled card and deck. The card is transform-scaled, so its
   * layout height stays at the 600px virtual width; multiply by the scale to
   * get the visual height. Only the inner and deck are observed: observing
   * the frame or the scale area would feed the new height back into the
   * measurement.
   */
  useLayoutEffect(() => {
    const inner = innerRef.current;
    const deck = deckRef.current;
    if (!inner || !deck) {
      return;
    }
    const measure = () => {
      setNaturalHeight(
        Math.ceil(
          deck.offsetHeight +
            DECK_GAP +
            inner.offsetHeight * scale +
            FRAME_VERTICAL_INSET,
        ),
      );
    };
    measure();
    if (typeof ResizeObserver !== "function") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    observer.observe(deck);
    return () => observer.disconnect();
  }, [container, owned, preview, previewCss, scale]);

  useLayoutEffect(() => {
    setPlacement(
      placePreview(
        pointer,
        { width, height },
        { width: viewport.width, height: viewport.height },
      ),
    );
  }, [pointer, width, height, viewport.width, viewport.height]);

  const frontChoices = (preview?.choices ?? []).map((choice) => ({
    ...choice,
    isCorrect: undefined,
  }));

  // Render-time gate: only the current owner may paint a portal, so two panes
  // can never leave two thumbnails on screen. A dismissed preview keeps
  // rendering, hidden, so its layer is painted away before the panel removes
  // it; detaching a layer that was last drawn in the same frame can leave a
  // stale composited tile on screen.
  if (!owned && !dismissed) {
    return null;
  }

  return createPortal(
    <>
      {previewCss ? <style>{previewCss}</style> : null}
      <div
        ref={layerRef}
        className={styles.hoverPreview}
        style={{
          width,
          height,
          display: dismissed ? "none" : undefined,
          visibility: dismissed || !placement ? "hidden" : "visible",
          ...(placement && !dismissed
            ? { left: placement.left, top: placement.top }
            : {}),
        }}
        aria-hidden={dismissed || undefined}
        role="tooltip"
        data-testid="browse-row-preview"
        data-placement={placement?.placement}
      >
        <div ref={deckRef} className={styles.hoverPreviewDeck}>
          <DeckPathBreadcrumb path={row.deck_path} />
        </div>
        <div className={styles.hoverPreviewScaleOuter}>
          <div
            ref={innerRef}
            className={styles.hoverPreviewScaleInner}
            style={{
              width: VIRTUAL_WIDTH,
              transform: `scale(${scale})`,
            }}
          >
            <div className={`${styles.hoverPreviewCard} ${scopeClass}`}>
              {preview ? (
                preview.occlusion ? (
                  <>
                    <OcclusionCard
                      content={preview.occlusion}
                      revealed={false}
                      controls={false}
                    />
                    <hr className={styles.hoverPreviewRule} />
                    <OcclusionCard
                      content={preview.occlusion}
                      revealed
                      controls={false}
                    />
                  </>
                ) : (
                  <>
                  <TemplateSegments
                    segments={preview.front}
                    choices={frontChoices}
                    mode="static"
                  />
                  <hr className={styles.hoverPreviewRule} />
                  <TemplateSegments
                    segments={preview.back}
                    choices={preview.choices}
                    mode="static"
                    correctAnswers={preview.correctAnswersText}
                  />
                  </>
                )
              ) : (
                <>
                  <p className={styles.hoverPreviewFallback}>
                    {fieldDisplayText(row.sort_field)}
                  </p>
                  <hr className={styles.hoverPreviewRule} />
                  <p className={styles.hoverPreviewFallback}>
                    {fieldDisplayText(row.answer)}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </>,
    portalTargetOf(container),
  );
}

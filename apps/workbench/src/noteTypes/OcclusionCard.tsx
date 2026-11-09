import { useEffect, useMemo, useState } from "react";

import { CardMarkdown } from "./CardMarkdown";
import { MediaImage } from "../media/MediaImage";
import {
  shapeTargetGroup,
  type OcclusionShapeData,
  type OcclusionView,
} from "./occlusion";
import styles from "./OcclusionCard.module.css";

export interface OcclusionCardProps {
  content: OcclusionView;
  revealed: boolean;
  className?: string;
  /** Draw the Toggle Masks control on the answer side. */
  controls?: boolean;
}

function maskPoints(shape: OcclusionShapeData): string {
  return shape.points.map(([x, y]) => `${x},${y}`).join(" ");
}

export function OcclusionShapeGeometry({
  shape,
}: {
  shape: OcclusionShapeData;
}) {
  const first = shape.points[0];
  const second = shape.points[1];
  if (shape.kind === "rect") {
    if (!first || !second) {
      return null;
    }
    return (
      <rect
        x={Math.min(first[0], second[0])}
        y={Math.min(first[1], second[1])}
        width={Math.abs(second[0] - first[0])}
        height={Math.abs(second[1] - first[1])}
      />
    );
  }
  if (shape.kind === "ellipse") {
    if (!first || !second) {
      return null;
    }
    return (
      <ellipse
        cx={(first[0] + second[0]) / 2}
        cy={(first[1] + second[1]) / 2}
        rx={Math.abs(second[0] - first[0]) / 2}
        ry={Math.abs(second[1] - first[1]) / 2}
      />
    );
  }
  return <polygon points={maskPoints(shape)} />;
}

/**
 * One Image Occlusion card: the image with mask shapes over it. The target
 * group drives Anki's three modes:
 * - hide_all_guess_one: every mask is hidden; the answer reveals the target.
 * - hide_one_guess_one: only the target is hidden; the answer reveals it.
 * - hide_all_reveal_all: every mask is hidden; the answer reveals all.
 */
export function OcclusionCard({
  content,
  revealed,
  className,
  controls = true,
}: OcclusionCardProps) {
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    setShowAll(false);
  }, [content.targetGroup, content.mode, revealed]);

  const targetIds = useMemo(
    () =>
      new Set(
        content.shapes
          .filter(
            (shape) =>
              content.targetGroup === "" ||
              shapeTargetGroup(shape) === content.targetGroup,
          )
          .map((shape) => shape.id),
      ),
    [content.shapes, content.targetGroup],
  );

  function hidden(shape: OcclusionShapeData): boolean {
    if (showAll) {
      return false;
    }
    const isTarget = targetIds.has(shape.id);
    if (content.mode === "hide_one_guess_one") {
      return revealed ? false : isTarget;
    }
    if (content.mode === "hide_all_reveal_all") {
      return !revealed;
    }
    return revealed ? !isTarget : true;
  }

  const canToggle =
    controls &&
    revealed &&
    (content.mode === "hide_all_guess_one" ||
      content.mode === "hide_all_reveal_all");

  return (
    <div
      className={[styles.card, className].filter(Boolean).join(" ")}
      data-testid="occlusion-card"
      data-mode={content.mode}
      data-target-group={content.targetGroup}
      data-revealed={revealed ? "true" : "false"}
    >
      {content.header ? (
        <div className={styles.header}>
          <CardMarkdown content={content.header} />
        </div>
      ) : null}
      <div
        className={styles.viewport}
        role="img"
        aria-label={content.imageAlt || content.header || "Image occlusion"}
      >
        <MediaImage
          mediaId={content.mediaId}
          alt={content.imageAlt}
          className={styles.image}
          fallbackClassName={styles.imageFallback}
        />
        <svg
          className={styles.overlay}
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {content.shapes.map((shape) =>
            hidden(shape) ? (
              <g
                key={shape.id}
                className={styles.mask}
                data-shape-id={shape.id}
                data-hidden="true"
              >
                <OcclusionShapeGeometry shape={shape} />
              </g>
            ) : null,
          )}
        </svg>
      </div>
      {canToggle ? (
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Hide masks" : "Toggle masks"}
        </button>
      ) : null}
      {revealed && content.backExtra ? (
        <div className={styles.extra}>
          <CardMarkdown content={content.backExtra} />
        </div>
      ) : null}
    </div>
  );
}

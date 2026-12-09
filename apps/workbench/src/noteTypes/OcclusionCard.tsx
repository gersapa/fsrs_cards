import { useEffect, useMemo, useRef, useState } from "react";

import { CardMarkdown } from "./CardMarkdown";
import { MediaImage } from "../media/MediaImage";
import {
  DEFAULT_TEXT_FONT_SIZE,
  isAnnotationShape,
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

const ANNOTATION_COLOR = "#f59e0b";

function maskPoints(shape: OcclusionShapeData): string {
  return shape.points.map(([x, y]) => `${x},${y}`).join(" ");
}

export function shapeCenter(shape: OcclusionShapeData): [number, number] {
  let x1 = 1;
  let y1 = 1;
  let x2 = 0;
  let y2 = 0;
  for (const [x, y] of shape.points) {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  }
  return [(x1 + x2) / 2, (y1 + y2) / 2];
}

export function rotationTransform(
  shape: OcclusionShapeData,
  imageAspect = 1,
): string | undefined {
  const angle = shape.angle ?? 0;
  if (!angle) {
    return undefined;
  }
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const aspect = Number.isFinite(imageAspect) && imageAspect > 0 ? imageAspect : 1;
  const [cx, cy] = shapeCenter(shape);
  // The SVG viewBox is 0..1 on both axes but is stretched non-uniformly to the
  // image box. Compensate with S^-1 R S so the rotation is rigid on screen.
  const a = cos;
  const b = sin * aspect;
  const c = -sin / aspect;
  const d = cos;
  const e = cx - a * cx - c * cy;
  const f = cy - b * cx - d * cy;
  return `matrix(${a} ${b} ${c} ${d} ${e} ${f})`;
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

export function ArrowAnnotation({ shape }: { shape: OcclusionShapeData }) {
  const start = shape.points[0];
  const end = shape.points[1];
  if (!start || !end) {
    return null;
  }
  const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
  const size = 0.018;
  const left: [number, number] = [
    end[0] - size * Math.cos(angle - 0.45),
    end[1] - size * Math.sin(angle - 0.45),
  ];
  const right: [number, number] = [
    end[0] - size * Math.cos(angle + 0.45),
    end[1] - size * Math.sin(angle + 0.45),
  ];
  return (
    <>
      <line
        x1={start[0]}
        y1={start[1]}
        x2={end[0]}
        y2={end[1]}
        stroke={ANNOTATION_COLOR}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      <polygon
        points={`${end[0]},${end[1]} ${left[0]},${left[1]} ${right[0]},${right[1]}`}
        fill={ANNOTATION_COLOR}
      />
    </>
  );
}

/**
 * One Image Occlusion card: the image with mask shapes over it. The target
 * group drives Anki's three modes:
 * - hide_all_guess_one: every mask is hidden; the answer reveals the target.
 * - hide_one_guess_one: only the target is hidden; the answer reveals it.
 * - hide_all_reveal_all: every mask is hidden; the answer reveals all.
 * Text and arrow annotations render in every state.
 */
export function OcclusionCard({
  content,
  revealed,
  className,
  controls = true,
}: OcclusionCardProps) {
  const [showAll, setShowAll] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [imageAspect, setImageAspect] = useState(1);
  useEffect(() => {
    setShowAll(false);
  }, [content.targetGroup, content.mode, revealed]);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    const update = () => setViewportHeight(element.clientHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const masks = useMemo(
    () => content.shapes.filter((shape) => !isAnnotationShape(shape)),
    [content.shapes],
  );
  const annotations = useMemo(
    () => content.shapes.filter(isAnnotationShape),
    [content.shapes],
  );
  const targetIds = useMemo(
    () =>
      new Set(
        masks
          .filter(
            (shape) =>
              content.targetGroup === "" ||
              shapeTargetGroup(shape) === content.targetGroup,
          )
          .map((shape) => shape.id),
      ),
    [masks, content.targetGroup],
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
      className={[styles.card, "fsrs-occlusion", className]
        .filter(Boolean)
        .join(" ")}
      data-testid="occlusion-card"
      data-mode={content.mode}
      data-target-group={content.targetGroup}
      data-revealed={revealed ? "true" : "false"}
    >
      {content.header ? (
        <div className={[styles.header, "fsrs-occlusion-header"].join(" ")}>
          <CardMarkdown content={content.header} />
        </div>
      ) : null}
      <div
        className={[styles.viewport, "fsrs-occlusion-viewport"].join(" ")}
        ref={viewportRef}
        role="img"
        aria-label={content.imageAlt || content.header || "Image occlusion"}
      >
        <MediaImage
          mediaId={content.mediaId}
          alt={content.imageAlt}
          className={[styles.image, "fsrs-occlusion-image"].join(" ")}
          fallbackClassName={[
            styles.imageFallback,
            "fsrs-occlusion-fallback",
          ].join(" ")}
          onLoad={(image) => {
            if (image.naturalWidth > 0 && image.naturalHeight > 0) {
              setImageAspect(image.naturalWidth / image.naturalHeight);
            }
          }}
        />
        <svg
          className={[styles.overlay, "fsrs-occlusion-overlay"].join(" ")}
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {masks.map((shape) =>
            hidden(shape) ? (
              <g
                key={shape.id}
                className={[styles.mask, "fsrs-occlusion-mask"].join(" ")}
                style={{
                  fill: shape.fill ?? content.maskColor,
                  fillOpacity: content.maskOpacity,
                }}
                data-shape-id={shape.id}
                data-hidden="true"
                transform={rotationTransform(shape, imageAspect)}
              >
                <OcclusionShapeGeometry shape={shape} />
              </g>
            ) : null,
          )}
          {annotations.map((shape) =>
            shape.kind === "arrow" ? (
              <g key={shape.id} transform={rotationTransform(shape, imageAspect)}>
                <ArrowAnnotation shape={shape} />
              </g>
            ) : null,
          )}
        </svg>
        {annotations.map((shape) =>
          shape.kind === "text" && shape.points[0] ? (
            <span
              key={shape.id}
              className={[
                styles.annotationText,
                "fsrs-occlusion-annotation",
              ].join(" ")}
              style={{
                left: `${shape.points[0][0] * 100}%`,
                top: `${shape.points[0][1] * 100}%`,
                transform: `translate(-50%, -50%) rotate(${shape.angle ?? 0}deg)`,
                fontSize: `${(shape.fontSize ?? DEFAULT_TEXT_FONT_SIZE) * viewportHeight}px`,
              }}
            >
              {shape.text}
            </span>
          ) : null,
        )}
      </div>
      {canToggle ? (
        <button
          type="button"
          className={[styles.toggle, "fsrs-occlusion-toggle"].join(" ")}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Hide masks" : "Toggle masks"}
        </button>
      ) : null}
      {revealed && content.backExtra ? (
        <div className={[styles.extra, "fsrs-occlusion-extra"].join(" ")}>
          <CardMarkdown content={content.backExtra} />
        </div>
      ) : null}
    </div>
  );
}

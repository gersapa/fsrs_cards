import { useRef, useState } from "react";
import type {
  ChangeEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import type { NoteTypeOut } from "@fsrs-cards/api-client";

import {
  MEDIA_ACCEPT,
  mediaAltFromName,
  mediaMarkdown,
  mediaRejectionHint,
  pickMediaFiles,
} from "../media/editorMedia";
import { useMediaContext } from "../media/MediaContext";
import { MediaImage } from "../media/MediaImage";
import { OcclusionShapeGeometry } from "../noteTypes/OcclusionCard";
import {
  OCCLUSION_MODE_LABELS,
  emptyOcclusionDocument,
  newOcclusionId,
  occlusionImageAlt,
  occlusionMediaId,
  occlusionSpecOf,
  parseOcclusion,
  serializeOcclusion,
  type OcclusionDocumentData,
  type OcclusionMode,
  type OcclusionShapeData,
} from "../noteTypes/occlusion";
import { useServices } from "../shell/PanelServicesContext";
import styles from "./ImageOcclusionEditor.module.css";

type Tool = "select" | "rect" | "ellipse" | "polygon";
type Point = [number, number];

export interface ImageOcclusionEditorProps {
  noteType: NoteTypeOut;
  fields: Record<string, string>;
  onChange: (name: string, value: string) => void;
  disabled?: boolean;
}

const TOOLS: Array<{ tool: Tool; label: string }> = [
  { tool: "select", label: "Select" },
  { tool: "rect", label: "Rectangle" },
  { tool: "ellipse", label: "Ellipse" },
  { tool: "polygon", label: "Polygon" },
];

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Authoring surface for Image Occlusion notes: upload an image, draw mask
 * shapes, group/ungroup them, and choose how they are presented. Every shape
 * (or grouped set) becomes one card.
 */
export function ImageOcclusionEditor({
  noteType,
  fields,
  onChange,
  disabled = false,
}: ImageOcclusionEditorProps) {
  const { client } = useServices();
  const media = useMediaContext();
  const spec = occlusionSpecOf(noteType);
  const [tool, setTool] = useState<Tool>("rect");
  const [selected, setSelected] = useState<string[]>([]);
  const [draft, setDraft] = useState<{
    kind: "rect" | "ellipse";
    start: Point;
    current: Point;
  } | null>(null);
  const [polygon, setPolygon] = useState<Point[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const surfaceRef = useRef<SVGSVGElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  if (!spec) {
    return null;
  }
  const document =
    parseOcclusion(fields[spec.occlusionField] ?? "") ??
    emptyOcclusionDocument();
  const image = fields[spec.imageField] ?? "";
  const mediaId = occlusionMediaId(image);
  const alt = occlusionImageAlt(image);

  function commit(next: OcclusionDocumentData): void {
    onChange(spec!.occlusionField, serializeOcclusion(next));
  }

  function localPoint(clientX: number, clientY: number): Point {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return [0.5, 0.5];
    }
    return [
      clamp((clientX - rect.left) / rect.width),
      clamp((clientY - rect.top) / rect.height),
    ];
  }

  function onPointerDown(
    event: ReactPointerEvent<SVGSVGElement>,
  ): void {
    if (disabled || !mediaId || tool === "polygon") {
      return;
    }
    if (tool === "select") {
      setSelected([]);
      return;
    }
    const point = localPoint(event.clientX, event.clientY);
    setDraft({ kind: tool, start: point, current: point });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(
    event: ReactPointerEvent<SVGSVGElement>,
  ): void {
    if (!draft) {
      return;
    }
    setDraft({
      ...draft,
      current: localPoint(event.clientX, event.clientY),
    });
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>): void {
    if (!draft) {
      return;
    }
    const width = Math.abs(draft.current[0] - draft.start[0]);
    const height = Math.abs(draft.current[1] - draft.start[1]);
    if (width > 0.01 && height > 0.01) {
      commit({
        ...document,
        shapes: [
          ...document.shapes,
          {
            id: newOcclusionId(),
            kind: draft.kind,
            group: null,
            points: [draft.start, draft.current],
          },
        ],
      });
    }
    setDraft(null);
    if (surfaceRef.current?.hasPointerCapture(event.pointerId)) {
      surfaceRef.current.releasePointerCapture(event.pointerId);
    }
  }

  function onClick(event: ReactMouseEvent<SVGSVGElement>): void {
    if (disabled || !mediaId || tool !== "polygon") {
      return;
    }
    setPolygon([
      ...polygon,
      localPoint(event.clientX, event.clientY),
    ]);
  }

  function finishPolygon(): void {
    if (polygon.length < 3) {
      return;
    }
    commit({
      ...document,
      shapes: [
        ...document.shapes,
        {
          id: newOcclusionId(),
          kind: "polygon",
          group: null,
          points: polygon,
        },
      ],
    });
    setPolygon([]);
  }

  function selectShape(
    event: ReactPointerEvent<SVGGElement>,
    shape: OcclusionShapeData,
  ): void {
    if (tool !== "select" || disabled) {
      return;
    }
    event.stopPropagation();
    setSelected((current) => {
      if (!event.shiftKey) {
        return [shape.id];
      }
      return current.includes(shape.id)
        ? current.filter((id) => id !== shape.id)
        : [...current, shape.id];
    });
  }

  function groupSelected(): void {
    if (selected.length < 2) {
      return;
    }
    const group = newOcclusionId();
    commit({
      ...document,
      shapes: document.shapes.map((shape) =>
        selected.includes(shape.id) ? { ...shape, group } : shape,
      ),
    });
  }

  function ungroupSelected(): void {
    commit({
      ...document,
      shapes: document.shapes.map((shape) =>
        selected.includes(shape.id) ? { ...shape, group: null } : shape,
      ),
    });
  }

  function deleteSelected(): void {
    commit({
      ...document,
      shapes: document.shapes.filter(
        (shape) => !selected.includes(shape.id),
      ),
    });
    setSelected([]);
  }

  function onKeyDown(event: ReactKeyboardEvent<SVGSVGElement>): void {
    if (
      (event.key === "Delete" || event.key === "Backspace") &&
      selected.length > 0
    ) {
      event.preventDefault();
      deleteSelected();
      return;
    }
    if (event.key === "Enter" && polygon.length >= 3) {
      event.preventDefault();
      finishPolygon();
      return;
    }
    if (event.key === "Escape") {
      setPolygon([]);
      setDraft(null);
      setSelected([]);
    }
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = "";
    const { accepted, rejected } = pickMediaFiles(chosen);
    const file = accepted[0];
    if (!file) {
      setError(
        mediaRejectionHint(rejected) ??
          "Choose a PNG, JPEG, or WebP image up to 10 MB.",
      );
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const uploaded = await client.uploadMedia(file);
      media?.putLocal(uploaded.media_id, file);
      onChange(
        spec!.imageField,
        mediaMarkdown(mediaAltFromName(file.name), uploaded.media_id),
      );
    } catch {
      setError("Could not upload that image.");
    } finally {
      setUploading(false);
    }
  }

  function textField(name: string, label: string, rows = 2) {
    return (
      <label className={styles.textField}>
        <span>{label}</span>
        <textarea
          rows={rows}
          value={fields[name] ?? ""}
          disabled={disabled}
          onChange={(event) => onChange(name, event.target.value)}
        />
      </label>
    );
  }

  const shapes = document.shapes.filter((shape) => shape.kind !== "text");

  return (
    <div className={styles.editor} data-testid="image-occlusion-editor">
      <div className={styles.toolbar}>
        {TOOLS.map((entry) => (
          <button
            key={entry.tool}
            type="button"
            className={[
              styles.toolButton,
              tool === entry.tool ? styles.toolActive : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-pressed={tool === entry.tool}
            disabled={disabled || !mediaId}
            onClick={() => {
              setTool(entry.tool);
              setPolygon([]);
            }}
          >
            {entry.label}
          </button>
        ))}
        <span className={styles.divider} aria-hidden="true" />
        <label className={styles.modeField}>
          <span>Mode</span>
          <select
            value={document.mode}
            disabled={disabled}
            onChange={(event) =>
              commit({
                ...document,
                mode: event.target.value as OcclusionMode,
              })
            }
          >
            {Object.entries(OCCLUSION_MODE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          {mediaId ? "Replace image" : "Choose image"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={MEDIA_ACCEPT}
          className={styles.fileInput}
          data-testid="occlusion-image-input"
          tabIndex={-1}
          onChange={(event) => void handleFiles(event)}
        />
      </div>

      <div className={styles.actions}>
        <span className={styles.count}>
          {shapes.length} mask{shapes.length === 1 ? "" : "s"} ·{" "}
          {selected.length} selected
        </span>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={disabled || selected.length < 2}
          onClick={groupSelected}
        >
          Group
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={disabled || selected.length === 0}
          onClick={ungroupSelected}
        >
          Ungroup
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={disabled || selected.length === 0}
          onClick={deleteSelected}
        >
          Delete
        </button>
        {polygon.length > 0 ? (
          <>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={polygon.length < 3}
              onClick={finishPolygon}
            >
              Finish polygon
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setPolygon([])}
            >
              Cancel polygon
            </button>
          </>
        ) : null}
      </div>

      {mediaId ? (
        <div className={styles.canvas}>
          <MediaImage
            mediaId={mediaId}
            alt={alt}
            className={styles.image}
            fallbackClassName={styles.imageFallback}
          />
          <svg
            ref={surfaceRef}
            className={styles.overlay}
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            role="application"
            aria-label="Image occlusion mask canvas"
            data-testid="occlusion-surface"
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onClick={onClick}
            onKeyDown={onKeyDown}
          >
            <rect x={0} y={0} width={1} height={1} fill="transparent" />
            {shapes.map((shape) => (
              <g
                key={shape.id}
                className={
                  selected.includes(shape.id)
                    ? styles.shapeSelected
                    : styles.shape
                }
                data-shape-id={shape.id}
                data-group={shape.group ?? undefined}
                pointerEvents={tool === "select" ? "auto" : "none"}
                onPointerDown={(event) => selectShape(event, shape)}
              >
                <OcclusionShapeGeometry shape={shape} />
              </g>
            ))}
            {draft ? (
              <g className={styles.draft}>
                <OcclusionShapeGeometry
                  shape={{
                    id: "draft",
                    kind: draft.kind,
                    points: [draft.start, draft.current],
                  }}
                />
              </g>
            ) : null}
            {polygon.length > 0 ? (
              <>
                <polyline
                  className={styles.polygonDraft}
                  points={polygon.map(([x, y]) => `${x},${y}`).join(" ")}
                />
                {polygon.map(([x, y], index) => (
                  <circle
                    key={index}
                    className={styles.polygonPoint}
                    cx={x}
                    cy={y}
                    r={0.008}
                  />
                ))}
              </>
            ) : null}
          </svg>
        </div>
      ) : (
        <div className={styles.dropzone}>
          <p>Choose a PNG, JPEG, or WebP image to start masking.</p>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
          >
            Choose image
          </button>
        </div>
      )}

      {uploading ? <p className={styles.hint}>Uploading image…</p> : null}
      {error ? <p className={styles.error}>{error}</p> : null}
      <p className={styles.hint}>
        Drag to draw rectangles and ellipses; select Polygon and click points,
        then press Enter or Finish. Each shape becomes one card; Group makes one
        card for the selected shapes.
      </p>

      {textField(spec.headerField, "Header")}
      {textField(spec.extraField, "Back Extra")}
      {textField("comments", "Comments", 1)}
    </div>
  );
}

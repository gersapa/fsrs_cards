import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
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
import {
  ArrowAnnotation,
  OcclusionShapeGeometry,
  rotationTransform,
} from "../noteTypes/OcclusionCard";
import {
  OCCLUSION_MODE_LABELS,
  emptyOcclusionDocument,
  isAnnotationShape,
  newOcclusionId,
  normalizeAngle,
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

type Tool =
  | "select"
  | "rect"
  | "ellipse"
  | "polygon"
  | "freehand"
  | "text"
  | "arrow";
type Point = [number, number];
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type Bounds = { x1: number; y1: number; x2: number; y2: number };

const TOOLS: Array<{ tool: Tool; label: string; glyph: string; key: string }> = [
  { tool: "select", label: "Select", glyph: "V", key: "v" },
  { tool: "rect", label: "Rectangle", glyph: "▭", key: "r" },
  { tool: "ellipse", label: "Ellipse", glyph: "◯", key: "o" },
  { tool: "polygon", label: "Polygon", glyph: "⬠", key: "p" },
  { tool: "freehand", label: "Freehand", glyph: "✎", key: "f" },
  { tool: "text", label: "Text", glyph: "T", key: "t" },
  { tool: "arrow", label: "Arrow", glyph: "↗", key: "a" },
];

const HANDLES: Array<{ handle: Handle; cursor: string }> = [
  { handle: "nw", cursor: "nwse-resize" },
  { handle: "n", cursor: "ns-resize" },
  { handle: "ne", cursor: "nesw-resize" },
  { handle: "e", cursor: "ew-resize" },
  { handle: "se", cursor: "nwse-resize" },
  { handle: "s", cursor: "ns-resize" },
  { handle: "sw", cursor: "nesw-resize" },
  { handle: "w", cursor: "ew-resize" },
];

const MIN_SIZE = 0.01;
const MAX_SHAPES = 300;

type Gesture =
  | { kind: "draw-rect" | "draw-ellipse" | "draw-arrow"; start: Point; current: Point }
  | { kind: "freehand"; points: Point[] }
  | { kind: "move"; start: Point; originals: OcclusionShapeData[] }
  | {
      kind: "resize";
      handle: Handle;
      start: Point;
      originals: OcclusionShapeData[];
      bounds: Bounds;
      angle: number;
      center: Point;
    }
  | {
      kind: "rotate";
      center: Point;
      startPointerAngle: number;
      originals: Array<{ id: string; angle: number }>;
    };

export interface ImageOcclusionEditorProps {
  noteType: NoteTypeOut;
  fields: Record<string, string>;
  onChange: (name: string, value: string) => void;
  disabled?: boolean;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function boundsOf(shapes: readonly OcclusionShapeData[]): Bounds | null {
  let x1 = 1;
  let y1 = 1;
  let x2 = 0;
  let y2 = 0;
  let found = false;
  for (const shape of shapes) {
    for (const [x, y] of shape.points) {
      x1 = Math.min(x1, x);
      y1 = Math.min(y1, y);
      x2 = Math.max(x2, x);
      y2 = Math.max(y2, y);
      found = true;
    }
  }
  return found ? { x1, y1, x2, y2 } : null;
}

function cloneShape(shape: OcclusionShapeData): OcclusionShapeData {
  return {
    ...shape,
    points: shape.points.map(([x, y]) => [x, y] as Point),
  };
}

function translateShape(
  shape: OcclusionShapeData,
  dx: number,
  dy: number,
): OcclusionShapeData {
  return {
    ...shape,
    points: shape.points.map(([x, y]) => [x + dx, y + dy] as Point),
  };
}

function scaleShape(
  shape: OcclusionShapeData,
  from: Bounds,
  to: Bounds,
): OcclusionShapeData {
  const width = from.x2 - from.x1;
  const height = from.y2 - from.y1;
  const sx = width > 0 ? (to.x2 - to.x1) / width : 1;
  const sy = height > 0 ? (to.y2 - to.y1) / height : 1;
  return {
    ...shape,
    points: shape.points.map(
      ([x, y]) =>
        [
          clamp01(to.x1 + (x - from.x1) * sx),
          clamp01(to.y1 + (y - from.y1) * sy),
        ] as Point,
    ),
  };
}

function replaceShapes(
  shapes: readonly OcclusionShapeData[],
  replacements: readonly OcclusionShapeData[],
): OcclusionShapeData[] {
  const byId = new Map(replacements.map((shape) => [shape.id, shape]));
  return shapes.map((shape) => byId.get(shape.id) ?? shape);
}

function clampedDelta(
  originals: readonly OcclusionShapeData[],
  dx: number,
  dy: number,
): [number, number] {
  const bounds = boundsOf(originals);
  if (!bounds) {
    return [dx, dy];
  }
  return [
    Math.min(Math.max(dx, -bounds.x1), 1 - bounds.x2),
    Math.min(Math.max(dy, -bounds.y1), 1 - bounds.y2),
  ];
}

function rotatePoint(point: Point, center: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point[0] - center[0];
  const dy = point[1] - center[1];
  return [
    center[0] + dx * cos - dy * sin,
    center[1] + dx * sin + dy * cos,
  ];
}

function handlePercent(handle: Handle): [number, number] {
  const x = handle.includes("w") ? 0 : handle.includes("e") ? 100 : 50;
  const y = handle.includes("n") ? 0 : handle.includes("s") ? 100 : 50;
  return [x, y];
}

function resizeBounds(
  bounds: Bounds,
  handle: Handle,
  point: Point,
): Bounds | null {
  let { x1, y1, x2, y2 } = bounds;
  if (handle.includes("w")) {
    x1 = point[0];
  }
  if (handle.includes("e")) {
    x2 = point[0];
  }
  if (handle.includes("n")) {
    y1 = point[1];
  }
  if (handle.includes("s")) {
    y2 = point[1];
  }
  const next = {
    x1: clamp01(Math.min(x1, x2)),
    y1: clamp01(Math.min(y1, y2)),
    x2: clamp01(Math.max(x1, x2)),
    y2: clamp01(Math.max(y1, y2)),
  };
  if (next.x2 - next.x1 < MIN_SIZE || next.y2 - next.y1 < MIN_SIZE) {
    return null;
  }
  return next;
}

function annotationLabel(shape: OcclusionShapeData): string {
  if (shape.kind === "text") {
    return shape.text ?? "Text";
  }
  return "Arrow";
}

/**
 * Native-Anki-style Image Occlusion authoring surface: tool rail, selection
 * with move/resize handles, zoom, mask visibility, undo/redo, grouping,
 * freehand, text and arrow annotations, color and opacity.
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
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [polygon, setPolygon] = useState<Point[]>([]);
  const [zoom, setZoom] = useState(1);
  const [availableHeight, setAvailableHeight] = useState(520);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [imageSize, setImageSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [grid, setGrid] = useState(false);
  const [snap, setSnap] = useState(false);
  const [masksVisible, setMasksVisible] = useState(true);
  const [textDraft, setTextDraft] = useState<{
    id: string | null;
    point: Point;
    value: string;
  } | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const surfaceRef = useRef<SVGSVGElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recordedRef = useRef(false);
  const textCommitRef = useRef(false);

  const initialImage = spec ? fields[spec.imageField] ?? "" : "";
  const initialMediaId = occlusionMediaId(initialImage);

  useEffect(() => {
    const parent = rootRef.current?.parentElement;
    if (parent === null || parent === undefined) {
      return;
    }
    const update = () => {
      setAvailableHeight(Math.max(320, parent.clientHeight));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = viewportRef.current;
    if (element === null) {
      setViewportSize({ width: 0, height: 0 });
      return;
    }
    const update = () => {
      setViewportSize({
        width: Math.max(0, element.clientWidth - 16),
        height: Math.max(0, element.clientHeight - 16),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [initialMediaId]);

  useEffect(() => {
    setImageReady(false);
    setImageSize(null);
  }, [initialMediaId]);

  if (!spec) {
    return null;
  }
  const document: OcclusionDocumentData =
    parseOcclusion(fields[spec.occlusionField] ?? "") ??
    emptyOcclusionDocument();
  const image = fields[spec.imageField] ?? "";
  const mediaId = occlusionMediaId(image);
  const alt = occlusionImageAlt(image);
  const fit =
    imageSize &&
    viewportSize.width > 0 &&
    viewportSize.height > 0
      ? Math.min(
          viewportSize.width / imageSize.width,
          viewportSize.height / imageSize.height,
        )
      : 1;
  const stageWidth = imageSize
    ? Math.max(1, Math.round(imageSize.width * fit * zoom))
    : 0;
  const stageHeight = imageSize
    ? Math.max(1, Math.round(imageSize.height * fit * zoom))
    : 0;
  const shapes = document.shapes;
  const masks = shapes.filter((shape) => !isAnnotationShape(shape));
  const annotations = shapes.filter(isAnnotationShape);
  const selectedShapes = shapes.filter((shape) => selected.includes(shape.id));
  const selectionBounds = boundsOf(selectedShapes);
  const selectionAngle =
    selectedShapes.length === 1
      ? normalizeAngle(selectedShapes[0]?.angle ?? 0)
      : 0;
  const selectionCenterPoint: Point = selectionBounds
    ? [
        (selectionBounds.x1 + selectionBounds.x2) / 2,
        (selectionBounds.y1 + selectionBounds.y2) / 2,
      ]
    : [0.5, 0.5];

  function snapValue(value: number): number {
    return snap ? Math.round(value * 40) / 40 : value;
  }

  function localPoint(clientX: number, clientY: number): Point {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return [0.5, 0.5];
    }
    return [
      snapValue(clamp01((clientX - rect.left) / rect.width)),
      snapValue(clamp01((clientY - rect.top) / rect.height)),
    ];
  }

  function commit(next: OcclusionDocumentData): void {
    onChange(spec!.occlusionField, serializeOcclusion(next));
  }

  function recordHistory(): void {
    setHistory((current) => [
      ...current.slice(-99),
      serializeOcclusion(document),
    ]);
    setFuture([]);
  }

  function apply(next: OcclusionDocumentData): void {
    recordHistory();
    commit(next);
  }

  function replaceDocument(next: string): void {
    onChange(spec!.occlusionField, next);
  }

  function undo(): void {
    const previous = history[history.length - 1];
    if (!previous) {
      return;
    }
    setHistory(history.slice(0, -1));
    setFuture([serializeOcclusion(document), ...future].slice(0, 100));
    setSelected([]);
    replaceDocument(previous);
  }

  function redo(): void {
    const next = future[0];
    if (!next) {
      return;
    }
    setFuture(future.slice(1));
    setHistory([...history.slice(-99), serializeOcclusion(document)]);
    setSelected([]);
    replaceDocument(next);
  }

  function startMove(
    event: ReactPointerEvent<Element>,
    shape: OcclusionShapeData,
  ): void {
    if (disabled || tool !== "select") {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    rootRef.current?.focus();
    const point = localPoint(event.clientX, event.clientY);
    let nextSelected = selected;
    if (event.shiftKey) {
      nextSelected = selected.includes(shape.id)
        ? selected.filter((id) => id !== shape.id)
        : [...selected, shape.id];
      setSelected(nextSelected);
      return;
    }
    if (!selected.includes(shape.id)) {
      nextSelected = [shape.id];
      setSelected(nextSelected);
    }
    const originals = shapes
      .filter((entry) => nextSelected.includes(entry.id))
      .map(cloneShape);
    recordedRef.current = false;
    setGesture({ kind: "move", start: point, originals });
    surfaceRef.current?.setPointerCapture(event.pointerId);
  }

  function startResize(
    event: ReactPointerEvent<HTMLElement>,
    handle: Handle,
  ): void {
    if (!selectionBounds) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    rootRef.current?.focus();
    const point = localPoint(event.clientX, event.clientY);
    const originals = selectedShapes.map(cloneShape);
    recordedRef.current = false;
    setGesture({
      kind: "resize",
      handle,
      start: point,
      originals,
      bounds: { ...selectionBounds },
      angle: selectionAngle,
      center: selectionCenterPoint,
    });
    surfaceRef.current?.setPointerCapture(event.pointerId);
  }

  function startRotate(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (selectedShapes.length === 0 || !selectionBounds) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    rootRef.current?.focus();
    const point = localPoint(event.clientX, event.clientY);
    const center = selectionCenterPoint;
    recordedRef.current = false;
    setGesture({
      kind: "rotate",
      center,
      startPointerAngle: Math.atan2(
        point[1] - center[1],
        point[0] - center[0],
      ),
      originals: selectedShapes.map((shape) => ({
        id: shape.id,
        angle: normalizeAngle(shape.angle ?? 0),
      })),
    });
    surfaceRef.current?.setPointerCapture(event.pointerId);
  }

  function startDraw(event: ReactPointerEvent<SVGSVGElement>): void {
    if (disabled || !mediaId || !imageReady) {
      return;
    }
    event.preventDefault();
    rootRef.current?.focus();
    if (tool === "select") {
      setSelected([]);
      return;
    }
    const point = localPoint(event.clientX, event.clientY);
    if (tool === "polygon") {
      setPolygon([...polygon, point]);
      return;
    }
    if (tool === "text") {
      setTextDraft({ id: null, point, value: "" });
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "freehand") {
      setGesture({ kind: "freehand", points: [point] });
      return;
    }
    if (tool === "rect" || tool === "ellipse" || tool === "arrow") {
      setGesture({
        kind: tool === "rect"
          ? "draw-rect"
          : tool === "ellipse"
            ? "draw-ellipse"
            : "draw-arrow",
        start: point,
        current: point,
      });
    }
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>): void {
    if (!gesture) {
      return;
    }
    const point = localPoint(event.clientX, event.clientY);
    if (gesture.kind === "freehand") {
      const last = gesture.points[gesture.points.length - 1];
      if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.004) {
        return;
      }
      setGesture({ kind: "freehand", points: [...gesture.points, point] });
      return;
    }
    if (
      gesture.kind === "draw-rect" ||
      gesture.kind === "draw-ellipse" ||
      gesture.kind === "draw-arrow"
    ) {
      setGesture({ ...gesture, current: point });
      return;
    }
    if (gesture.kind === "move") {
      const dx = point[0] - gesture.start[0];
      const dy = point[1] - gesture.start[1];
      if (!recordedRef.current) {
        if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
          return;
        }
        recordHistory();
        recordedRef.current = true;
      }
      const [safeX, safeY] = clampedDelta(gesture.originals, dx, dy);
      commit({
        ...document,
        shapes: replaceShapes(
          document.shapes,
          gesture.originals.map((shape) => translateShape(shape, safeX, safeY)),
        ),
      });
      return;
    }
    if (gesture.kind === "resize") {
      if (!recordedRef.current) {
        recordHistory();
        recordedRef.current = true;
      }
      const localPointForResize = gesture.angle
        ? rotatePoint(point, gesture.center, -gesture.angle)
        : point;
      const nextBounds = resizeBounds(
        gesture.bounds,
        gesture.handle,
        localPointForResize,
      );
      if (!nextBounds) {
        return;
      }
      commit({
        ...document,
        shapes: replaceShapes(
          document.shapes,
          gesture.originals.map((shape) =>
            scaleShape(shape, gesture.bounds, nextBounds),
          ),
        ),
      });
      return;
    }
    if (gesture.kind === "rotate") {
      const currentAngle = Math.atan2(
        point[1] - gesture.center[1],
        point[0] - gesture.center[0],
      );
      let delta =
        ((currentAngle - gesture.startPointerAngle) * 180) / Math.PI;
      if (!recordedRef.current) {
        if (Math.abs(delta) < 0.5) {
          return;
        }
        recordHistory();
        recordedRef.current = true;
      }
      if (event.shiftKey) {
        delta = Math.round(delta / 15) * 15;
      }
      commit({
        ...document,
        shapes: document.shapes.map((shape) => {
          const original = gesture.originals.find(
            (entry) => entry.id === shape.id,
          );
          return original
            ? { ...shape, angle: normalizeAngle(original.angle + delta) }
            : shape;
        }),
      });
    }
  }

  function commitGesture(gestureToCommit: Gesture): void {
    if (
      gestureToCommit.kind === "draw-rect" ||
      gestureToCommit.kind === "draw-ellipse"
    ) {
      const width = Math.abs(
        gestureToCommit.current[0] - gestureToCommit.start[0],
      );
      const height = Math.abs(
        gestureToCommit.current[1] - gestureToCommit.start[1],
      );
      if (width > MIN_SIZE && height > MIN_SIZE) {
        const id = newOcclusionId();
        apply({
          ...document,
          shapes: [
            ...document.shapes,
            {
              id,
              kind:
                gestureToCommit.kind === "draw-rect" ? "rect" : "ellipse",
              group: null,
              points: [gestureToCommit.start, gestureToCommit.current],
            },
          ],
        });
        setSelected([id]);
        setTool("select");
        return;
      }
      setSelected([]);
      return;
    }
    if (gestureToCommit.kind === "draw-arrow") {
      const length = Math.hypot(
        gestureToCommit.current[0] - gestureToCommit.start[0],
        gestureToCommit.current[1] - gestureToCommit.start[1],
      );
      if (length > 0.02) {
        const id = newOcclusionId();
        apply({
          ...document,
          shapes: [
            ...document.shapes,
            {
              id,
              kind: "arrow",
              group: null,
              points: [gestureToCommit.start, gestureToCommit.current],
            },
          ],
        });
        setSelected([id]);
        setTool("select");
        return;
      }
      setSelected([]);
      return;
    }
    if (gestureToCommit.kind === "freehand") {
      if (gestureToCommit.points.length >= 2) {
        const id = newOcclusionId();
        apply({
          ...document,
          shapes: [
            ...document.shapes,
            {
              id,
              kind: "freehand",
              group: null,
              points: gestureToCommit.points,
            },
          ],
        });
        setSelected([id]);
        setTool("select");
      }
    }
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>): void {
    if (gesture) {
      commitGesture(gesture);
      setGesture(null);
    }
    if (surfaceRef.current?.hasPointerCapture(event.pointerId)) {
      surfaceRef.current.releasePointerCapture(event.pointerId);
    }
  }

  function finishPolygon(): void {
    if (polygon.length < 3) {
      return;
    }
    const id = newOcclusionId();
    apply({
      ...document,
      shapes: [
        ...document.shapes,
        { id, kind: "polygon", group: null, points: polygon },
      ],
    });
    setPolygon([]);
    setSelected([id]);
    setTool("select");
  }

  function commitText(): void {
    if (!textDraft || textCommitRef.current) {
      return;
    }
    textCommitRef.current = true;
    window.setTimeout(() => {
      textCommitRef.current = false;
    }, 0);
    const value = textDraft.value.trim();
    if (textDraft.id === null) {
      if (value) {
        const id = newOcclusionId();
        apply({
          ...document,
          shapes: [
            ...document.shapes,
            { id, kind: "text", group: null, points: [textDraft.point], text: value },
          ],
        });
        setSelected([id]);
      }
    } else if (value) {
      apply({
        ...document,
        shapes: document.shapes.map((shape) =>
          shape.id === textDraft.id ? { ...shape, text: value } : shape,
        ),
      });
    } else {
      apply({
        ...document,
        shapes: document.shapes.filter((shape) => shape.id !== textDraft.id),
      });
    }
    setTextDraft(null);
    setTool("select");
  }

  function groupSelected(): void {
    if (selected.length < 2) {
      return;
    }
    const group = newOcclusionId();
    apply({
      ...document,
      shapes: document.shapes.map((shape) =>
        selected.includes(shape.id) && !isAnnotationShape(shape)
          ? { ...shape, group }
          : shape,
      ),
    });
  }

  function ungroupSelected(): void {
    apply({
      ...document,
      shapes: document.shapes.map((shape) =>
        selected.includes(shape.id) ? { ...shape, group: null } : shape,
      ),
    });
  }

  function deleteSelected(): void {
    if (selected.length === 0) {
      return;
    }
    apply({
      ...document,
      shapes: document.shapes.filter(
        (shape) => !selected.includes(shape.id),
      ),
    });
    setSelected([]);
  }

  function duplicateSelected(): void {
    if (selected.length === 0 || shapes.length + selected.length > MAX_SHAPES) {
      return;
    }
    const copies = selectedShapes.map((shape) => ({
      ...cloneShape(shape),
      id: newOcclusionId(),
      group: null,
      points: shape.points.map(
        ([x, y]) => [clamp01(x + 0.02), clamp01(y + 0.02)] as Point,
      ),
    }));
    apply({ ...document, shapes: [...document.shapes, ...copies] });
    setSelected(copies.map((shape) => shape.id));
  }

  function selectAll(): void {
    setSelected(shapes.map((shape) => shape.id));
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      event.preventDefault();
      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "y") {
      event.preventDefault();
      redo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "d") {
      event.preventDefault();
      duplicateSelected();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "a") {
      event.preventDefault();
      selectAll();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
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
      setGesture(null);
      setPolygon([]);
      setTextDraft(null);
      setSelected([]);
      return;
    }
    if (
      selected.length > 0 &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      event.preventDefault();
      const step = event.shiftKey ? 0.02 : 0.005;
      const deltaX =
        event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const deltaY =
        event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      const [safeX, safeY] = clampedDelta(selectedShapes, deltaX, deltaY);
      if (safeX !== 0 || safeY !== 0) {
        apply({
          ...document,
          shapes: document.shapes.map((shape) =>
            selected.includes(shape.id)
              ? translateShape(shape, safeX, safeY)
              : shape,
          ),
        });
      }
      return;
    }
    const entry = TOOLS.find((candidate) => candidate.key === key);
    if (entry && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      setTool(entry.tool);
      setPolygon([]);
      setTextDraft(null);
    }
  }

  async function uploadImageFiles(chosen: File[]): Promise<void> {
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

  async function handleFiles(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = "";
    await uploadImageFiles(chosen);
  }

  function onPaste(event: ReactClipboardEvent<HTMLDivElement>): void {
    const files = Array.from(event.clipboardData.files ?? []);
    if (!files.some((file) => file.type.startsWith("image/"))) {
      return;
    }
    event.preventDefault();
    void uploadImageFiles(files);
  }

  function onDrop(event: ReactDragEvent<HTMLDivElement>): void {
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    void uploadImageFiles(files);
  }

  function onDragOver(event: ReactDragEvent<HTMLDivElement>): void {
    if (event.dataTransfer.types.includes("Files")) {
      event.preventDefault();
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

  const draftShape: OcclusionShapeData | null =
    gesture &&
    (gesture.kind === "draw-rect" ||
      gesture.kind === "draw-ellipse" ||
      gesture.kind === "draw-arrow")
      ? {
          id: "draft",
          kind:
            gesture.kind === "draw-rect"
              ? "rect"
              : gesture.kind === "draw-ellipse"
                ? "ellipse"
                : "arrow",
          points: [gesture.start, gesture.current],
        }
      : null;

  return (
    <div
      className={styles.editor}
      data-testid="image-occlusion-editor"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragStart={(event) => event.preventDefault()}
    >
      <div
        className={styles.canvasArea}
        data-testid="occlusion-canvas-area"
        style={{ height: `${availableHeight}px` }}
      >
      <div className={styles.topBar}>
        <div className={styles.barGroup}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
            disabled={disabled || history.length === 0}
            onClick={undo}
          >
            ↶
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Redo"
            title="Redo (Ctrl/Cmd+Shift+Z)"
            disabled={disabled || future.length === 0}
            onClick={redo}
          >
            ↷
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoom <= 0.25}
            onClick={() => setZoom((value) => Math.max(0.25, value - 0.25))}
          >
            −
          </button>
          <span className={styles.zoomLabel}>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoom >= 4}
            onClick={() => setZoom((value) => Math.min(4, value + 0.25))}
          >
            +
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Fit to view"
            title="Fit to view"
            onClick={() => setZoom(1)}
          >
            ⤢
          </button>
        </div>
        <div className={styles.barGroup}>
          <button
            type="button"
            className={[styles.iconButton, grid ? styles.activeButton : ""]
              .filter(Boolean)
              .join(" ")}
            aria-label="Grid"
            aria-pressed={grid}
            title="Show grid"
            onClick={() => setGrid((value) => !value)}
          >
            #
          </button>
          <button
            type="button"
            className={[styles.iconButton, masksVisible ? styles.activeButton : ""]
              .filter(Boolean)
              .join(" ")}
            aria-label="Toggle mask visibility"
            aria-pressed={masksVisible}
            title="Show or hide masks"
            onClick={() => setMasksVisible((value) => !value)}
          >
            👁
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Delete selected"
            title="Delete selected (Delete)"
            disabled={disabled || selected.length === 0}
            onClick={deleteSelected}
          >
            🗑
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Duplicate selected"
            title="Duplicate selected (Ctrl/Cmd+D)"
            disabled={disabled || selected.length === 0}
            onClick={duplicateSelected}
          >
            ⧉
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Group selected"
            title="Group selected masks"
            disabled={disabled || selected.length < 2}
            onClick={groupSelected}
          >
            ▣
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Ungroup selected"
            title="Ungroup selected masks"
            disabled={disabled || selected.length === 0}
            onClick={ungroupSelected}
          >
            ⬚
          </button>
        </div>
      </div>

      <div className={styles.settings}>
          <label className={styles.settingRow}>
            <span>Mode</span>
            <select
              value={document.mode}
              disabled={disabled}
              onChange={(event) =>
                apply({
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
          <label className={styles.settingRow}>
            <span>Card mask color</span>
            <input
              type="color"
              value={document.maskColor}
              disabled={disabled}
              onChange={(event) =>
                apply({ ...document, maskColor: event.target.value })
              }
            />
          </label>
          <label className={styles.settingRow}>
            <span>Card opacity</span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={document.maskOpacity}
              disabled={disabled}
              onChange={(event) =>
                apply({
                  ...document,
                  maskOpacity: Number(event.target.value),
                })
              }
            />
          </label>
          <label className={styles.settingRow}>
            <span>Snap</span>
            <input
              type="checkbox"
              checked={snap}
              onChange={(event) => setSnap(event.target.checked)}
            />
          </label>
        </div>

      <div className={styles.workspace}>
        <div className={styles.toolRail} role="toolbar" aria-label="Mask tools">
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
              aria-label={entry.label}
              aria-pressed={tool === entry.tool}
              title={`${entry.label} (${entry.key.toUpperCase()})`}
              disabled={disabled || !mediaId || !imageReady}
              onClick={() => {
                setTool(entry.tool);
                setPolygon([]);
                setTextDraft(null);
              }}
            >
              {entry.glyph}
            </button>
          ))}
        </div>

        <div className={styles.main}>
          {mediaId ? (
            <div
              className={styles.canvasViewport}
              data-testid="occlusion-canvas-viewport"
              ref={viewportRef}
            >
              {!imageReady ? (
                <div className={styles.loading}>
                  {error ? "Image unavailable" : "Loading image…"}
                </div>
              ) : null}
              <div className={styles.canvasCenter}>
              <div
                className={styles.stage}
                data-testid="occlusion-stage"
                style={{ width: stageWidth, height: stageHeight }}
              >
                <MediaImage
                  mediaId={mediaId}
                  alt={alt}
                  className={styles.image}
                  fallbackClassName={styles.imageFallback}
                  loading="eager"
                  onLoad={(element) => {
                    if (element.naturalWidth > 0 && element.naturalHeight > 0) {
                      setImageSize({
                        width: element.naturalWidth,
                        height: element.naturalHeight,
                      });
                      setImageReady(true);
                    }
                  }}
                  onError={() => setError("The image could not be loaded.")}
                />
                <svg
                  ref={surfaceRef}
                  className={styles.overlay}
                  viewBox="0 0 1 1"
                  preserveAspectRatio="none"
                  role="application"
                  aria-label="Image occlusion mask canvas"
                  data-testid="occlusion-surface"
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerDown={startDraw}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onDoubleClick={() => {
                    if (tool === "polygon") {
                      finishPolygon();
                    }
                  }}
                >
                  {grid ? (
                    <g className={styles.grid}>
                      {Array.from({ length: 9 }, (_, index) => {
                        const at = (index + 1) / 10;
                        return (
                          <g key={at}>
                            <line x1={at} y1={0} x2={at} y2={1} />
                            <line x1={0} y1={at} x2={1} y2={at} />
                          </g>
                        );
                      })}
                    </g>
                  ) : null}
                  {masks.map((shape) => (
                    <g
                      key={shape.id}
                      className={[
                        styles.shape,
                        selected.includes(shape.id) ? styles.shapeSelected : "",
                        masksVisible ? "" : styles.shapeHidden,
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-shape-id={shape.id}
                      data-group={shape.group ?? undefined}
                      transform={rotationTransform(shape)}
                      style={{
                        fill: masksVisible ? document.maskColor : "transparent",
                        fillOpacity: masksVisible ? document.maskOpacity : 0,
                        stroke: "#000",
                        strokeOpacity: masksVisible ? 1 : 0.5,
                        pointerEvents:
                          tool === "select" ? "auto" : "none",
                      }}
                      onPointerDown={(event) => startMove(event, shape)}
                    >
                      <OcclusionShapeGeometry shape={shape} />
                    </g>
                  ))}
                  {annotations.map((shape) =>
                    shape.kind === "arrow" ? (
                      <g
                        key={shape.id}
                        className={[
                          styles.annotation,
                          selected.includes(shape.id)
                            ? styles.annotationSelected
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        data-shape-id={shape.id}
                        transform={rotationTransform(shape)}
                        style={{
                          pointerEvents:
                            tool === "select" ? "auto" : "none",
                        }}
                        onPointerDown={(event) => startMove(event, shape)}
                      >
                        <line
                          className={styles.arrowHit}
                          x1={shape.points[0]?.[0]}
                          y1={shape.points[0]?.[1]}
                          x2={shape.points[1]?.[0]}
                          y2={shape.points[1]?.[1]}
                        />
                        <ArrowAnnotation shape={shape} />
                      </g>
                    ) : null,
                  )}
                  {selectedShapes
                    .filter((shape) => !isAnnotationShape(shape))
                    .map((shape) => (
                      <g
                        key={`outline-${shape.id}`}
                        className={styles.selectionOutline}
                        transform={rotationTransform(shape)}
                        pointerEvents="none"
                      >
                        <OcclusionShapeGeometry shape={shape} />
                      </g>
                    ))}
                  {draftShape ? (
                    <g className={styles.draft} pointerEvents="none">
                      <OcclusionShapeGeometry shape={draftShape} />
                    </g>
                  ) : null}
                  {gesture?.kind === "freehand" ? (
                    <polyline
                      className={styles.draftLine}
                      points={gesture.points
                        .map(([x, y]) => `${x},${y}`)
                        .join(" ")}
                      fill="none"
                      pointerEvents="none"
                    />
                  ) : null}
                  {polygon.length > 0 ? (
                    <>
                      <polyline
                        className={styles.draftLine}
                        points={polygon.map(([x, y]) => `${x},${y}`).join(" ")}
                        fill="none"
                        pointerEvents="none"
                      />
                      {polygon.map(([x, y], index) => (
                        <circle
                          key={index}
                          className={styles.draftPoint}
                          cx={x}
                          cy={y}
                          r={0.006}
                          pointerEvents="none"
                        />
                      ))}
                    </>
                  ) : null}
                </svg>
                {annotations.map((shape) =>
                  shape.kind === "text" && shape.points[0] ? (
                    <span
                      key={shape.id}
                      className={[
                        styles.annotationText,
                        selected.includes(shape.id)
                          ? styles.annotationTextSelected
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={{
                        left: `${shape.points[0][0] * 100}%`,
                        top: `${shape.points[0][1] * 100}%`,
                        transform: `translate(-50%, -50%) rotate(${shape.angle ?? 0}deg)`,
                        pointerEvents:
                          tool === "select" ? "auto" : "none",
                      }}
                      title={annotationLabel(shape)}
                      onPointerDown={(event) => startMove(event, shape)}
                      onDoubleClick={() =>
                        setTextDraft({
                          id: shape.id,
                          point: shape.points[0] ?? [0.5, 0.5],
                          value: shape.text ?? "",
                        })
                      }
                    >
                      {shape.text}
                    </span>
                  ) : null,
                )}
                {textDraft ? (
                  <input
                    className={styles.textInput}
                    style={{
                      left: `${textDraft.point[0] * 100}%`,
                      top: `${textDraft.point[1] * 100}%`,
                    }}
                    autoFocus
                    value={textDraft.value}
                    placeholder="Label text"
                    aria-label="Annotation text"
                    onChange={(event) =>
                      setTextDraft({ ...textDraft, value: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitText();
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setTextDraft(null);
                      }
                    }}
                    onBlur={commitText}
                  />
                ) : null}
                {selectionBounds ? (
                  <div
                    className={styles.selectionLayer}
                    style={{
                      left: `${selectionBounds.x1 * 100}%`,
                      top: `${selectionBounds.y1 * 100}%`,
                      width: `${(selectionBounds.x2 - selectionBounds.x1) * 100}%`,
                      height: `${(selectionBounds.y2 - selectionBounds.y1) * 100}%`,
                      transform: selectionAngle
                        ? `rotate(${selectionAngle}deg)`
                        : undefined,
                    }}
                  >
                    <div className={styles.selectionBox} />
                    {HANDLES.map(({ handle, cursor }) => {
                      const [x, y] = handlePercent(handle);
                      return (
                        <button
                          key={handle}
                          type="button"
                          className={styles.handle}
                          data-handle={handle}
                          aria-label={`Resize ${handle}`}
                          style={{
                            left: `${x}%`,
                            top: `${y}%`,
                            cursor,
                          }}
                          onPointerDown={(event) =>
                            startResize(event, handle)
                          }
                        />
                      );
                    })}
                    <div className={styles.rotateStem} aria-hidden="true" />
                    <button
                      type="button"
                      className={styles.rotateHandle}
                      aria-label="Rotate selection"
                      title="Rotate selection (Shift snaps to 15°)"
                      onPointerDown={startRotate}
                    >
                      ⟳
                    </button>
                  </div>
                ) : null}
              </div>
              </div>
            </div>
          ) : (
            <div className={styles.dropzone}>
              <p>Choose a PNG, JPEG, or WebP image to start masking.</p>
            </div>
          )}
          <div className={styles.footerRow}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={disabled || uploading}
              onClick={() => inputRef.current?.click()}
            >
              {mediaId ? "Replace image" : "Choose image"}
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
            <span className={styles.count}>
              {masks.length} mask{masks.length === 1 ? "" : "s"} ·{" "}
              {selected.length} selected · {document.mode.replaceAll("_", " ")}
            </span>
          </div>
          {uploading ? <p className={styles.hint}>Uploading image…</p> : null}
          {error ? <p className={styles.error}>{error}</p> : null}
          <p className={styles.hint}>
            {tool === "select"
              ? "Drag a shape to move it; use the handles to resize. Delete removes the selection, Ctrl/Cmd+D duplicates, Ctrl/Cmd+Z undoes."
              : tool === "polygon"
                ? "Click points, then Enter, Finish polygon, or double-click to close."
                : tool === "text"
                  ? "Click the image to place a label."
                  : "Drag on the image to draw. The new shape is selected so you can move or resize it."}
          </p>
        </div>
      </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={MEDIA_ACCEPT}
        className={styles.fileInput}
        data-testid="occlusion-image-input"
        tabIndex={-1}
        onChange={(event) => void handleFiles(event)}
      />

      {textField(spec.headerField, "Header")}
      {textField(spec.extraField, "Back Extra")}
      {textField("comments", "Comments", 1)}
    </div>
  );
}

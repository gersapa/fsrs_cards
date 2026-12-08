import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  CSSProperties,
} from "react";
import {
  mdiAlignHorizontalCenter,
  mdiAlignHorizontalLeft,
  mdiAlignHorizontalRight,
  mdiAlignVerticalBottom,
  mdiAlignVerticalCenter,
  mdiAlignVerticalTop,
  mdiContentCopy,
  mdiCursorDefaultOutline,
  mdiDeleteOutline,
  mdiEllipseOutline,
  mdiEye,
  mdiFormatAlignCenter,
  mdiFormatColorFill,
  mdiGroup,
  mdiMagnifyMinus,
  mdiMagnifyPlus,
  mdiMagnifyScan,
  mdiRectangleOutline,
  mdiRedo,
  mdiSelectAll,
  mdiSquare,
  mdiTextBox,
  mdiUndo,
  mdiUngroup,
  mdiVectorPolygonVariant,
  mdiViewDashboard,
} from "@mdi/js";
import type { NoteTypeOut } from "@fsrs-cards/api-client";

import {
  IMAGE_ACCEPT,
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
  DEFAULT_MASK_COLOR,
  DEFAULT_TEXT_FONT_SIZE,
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
import { HelpButton } from "../shell/HelpButton";
import { useServices } from "../shell/PanelServicesContext";
import { ImageOcclusionColorPicker } from "./ImageOcclusionColorPicker";
import { MdiIcon } from "./MdiIcon";
import styles from "./ImageOcclusionEditor.module.css";

type Tool = "select" | "rect" | "ellipse" | "polygon" | "text" | "fill";
type Point = [number, number];
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type Bounds = { x1: number; y1: number; x2: number; y2: number };

const TOOLS: Array<{ tool: Tool; label: string; icon: string; key: string }> = [
  { tool: "select", label: "Select", icon: mdiCursorDefaultOutline, key: "s" },
  { tool: "rect", label: "Rectangle", icon: mdiRectangleOutline, key: "r" },
  { tool: "ellipse", label: "Ellipse", icon: mdiEllipseOutline, key: "e" },
  { tool: "polygon", label: "Polygon", icon: mdiVectorPolygonVariant, key: "p" },
  { tool: "text", label: "Text", icon: mdiTextBox, key: "t" },
  { tool: "fill", label: "Fill", icon: mdiFormatColorFill, key: "c" },
];

type AlignEdge = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

const ALIGN_ACTIONS: Array<{
  edge: AlignEdge;
  label: string;
  icon: string;
  key: string;
}> = [
  { edge: "left", label: "Align Left", icon: mdiAlignHorizontalLeft, key: "Shift+L" },
  { edge: "hcenter", label: "Align H Centers", icon: mdiAlignHorizontalCenter, key: "Shift+H" },
  { edge: "right", label: "Align Right", icon: mdiAlignHorizontalRight, key: "Shift+R" },
  { edge: "top", label: "Align Top", icon: mdiAlignVerticalTop, key: "Shift+T" },
  { edge: "vcenter", label: "Align V Centers", icon: mdiAlignVerticalCenter, key: "Shift+V" },
  { edge: "bottom", label: "Align Bottom", icon: mdiAlignVerticalBottom, key: "Shift+B" },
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
  | { kind: "draw-rect" | "draw-ellipse"; start: Point; current: Point }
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
  /** Anki's Toggle Mask Editor hides the canvas while the note fields show. */
  visible?: boolean;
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

function textBounds(
  shape: OcclusionShapeData,
  imageAspect: number,
): Bounds | null {
  const anchor = shape.points[0];
  if (!anchor) {
    return null;
  }
  const fontSize = shape.fontSize ?? DEFAULT_TEXT_FONT_SIZE;
  const lines = (shape.text ?? "").split("\n");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  const width = Math.min(
    0.98,
    longest * fontSize * 0.55 * imageAspect + 0.02,
  );
  const height = Math.min(0.98, lines.length * fontSize * 1.2 + 0.02);
  return {
    x1: clamp01(anchor[0] - width / 2),
    x2: clamp01(anchor[0] + width / 2),
    y1: clamp01(anchor[1] - height / 2),
    y2: clamp01(anchor[1] + height / 2),
  };
}

function shapeBounds(
  shape: OcclusionShapeData,
  imageAspect: number,
): Bounds | null {
  return shape.kind === "text"
    ? textBounds(shape, imageAspect)
    : boundsOf([shape]);
}

function shapesBounds(
  shapes: readonly OcclusionShapeData[],
  imageAspect: number,
): Bounds | null {
  let x1 = 1;
  let y1 = 1;
  let x2 = 0;
  let y2 = 0;
  let found = false;
  for (const shape of shapes) {
    const bounds = shapeBounds(shape, imageAspect);
    if (!bounds) {
      continue;
    }
    x1 = Math.min(x1, bounds.x1);
    y1 = Math.min(y1, bounds.y1);
    x2 = Math.max(x2, bounds.x2);
    y2 = Math.max(y2, bounds.y2);
    found = true;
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
  const points = shape.points.map(
    ([x, y]) =>
      [
        clamp01(to.x1 + (x - from.x1) * sx),
        clamp01(to.y1 + (y - from.y1) * sy),
      ] as Point,
  );
  if (shape.kind === "text") {
    const factor = Math.min(10, Math.max(0.1, sy));
    return {
      ...shape,
      points,
      fontSize: (shape.fontSize ?? DEFAULT_TEXT_FONT_SIZE) * factor,
    };
  }
  return { ...shape, points };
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

function rotatePoint(
  point: Point,
  center: Point,
  degrees: number,
  aspect: number,
): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const dx = point[0] - center[0];
  const dy = point[1] - center[1];
  // Rotate in screen space; the SVG viewBox is stretched non-uniformly.
  return [
    center[0] + dx * cos - (dy * sin) / ratio,
    center[1] + dx * sin * ratio + dy * cos,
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
 * Anki 26.09.4-style Image Occlusion authoring surface: full-height tool rail,
 * top mask toolbar, selection with move/resize/rotate handles, zoom, undo/redo,
 * grouping, alignment, text and fill tools.
 */
export function ImageOcclusionEditor({
  noteType,
  fields,
  onChange,
  disabled = false,
  visible = true,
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
  const [modeOpen, setModeOpen] = useState(false);
  const [alignOpen, setAlignOpen] = useState(false);
  const [fillColor, setFillColor] = useState(DEFAULT_MASK_COLOR);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fillButtonRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recordedRef = useRef(false);
  const textCommitRef = useRef(false);
  const spaceRef = useRef(false);
  const panRef = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);

  const initialImage = spec ? fields[spec.imageField] ?? "" : "";
  const initialMediaId = occlusionMediaId(initialImage);
  const previousMediaIdRef = useRef(initialMediaId);

  useEffect(() => {
    const parent = rootRef.current?.parentElement;
    if (parent === null || parent === undefined) {
      return;
    }
    const update = () => {
      setAvailableHeight(Math.max(0, parent.clientHeight));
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
    // Do not clear a cached image that has already loaded during mount; only
    // reset when the media actually changes (replace image / reset).
    if (previousMediaIdRef.current === initialMediaId) {
      return;
    }
    previousMediaIdRef.current = initialMediaId;
    setImageReady(false);
    setImageSize(null);
  }, [initialMediaId]);

  useEffect(() => {
    const clear = () => {
      spaceRef.current = false;
      panRef.current = null;
    };
    window.addEventListener("blur", clear);
    return () => window.removeEventListener("blur", clear);
  }, []);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      if (disabled || !imageSize) {
        return;
      }
      zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [disabled, imageSize, zoom]);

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
  const imageAspect = imageSize ? imageSize.height / imageSize.width : 1;
  const rotationAspect = imageSize ? imageSize.width / imageSize.height : 1;
  const shapes = document.shapes;
  const masks = shapes.filter((shape) => !isAnnotationShape(shape));
  const annotations = shapes.filter(isAnnotationShape);
  const selectedShapes = shapes.filter((shape) => selected.includes(shape.id));
  const selectionBounds = shapesBounds(selectedShapes, imageAspect);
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
  const textDraftLines = textDraft ? textDraft.value.split("\n") : [];
  const textDraftRows = Math.max(1, textDraftLines.length);
  const textDraftCols = Math.max(4, ...textDraftLines.map((line) => line.length));
  const textDraftFontSize = textDraft
    ? textDraft.id
      ? (shapes.find((shape) => shape.id === textDraft.id)?.fontSize ??
          DEFAULT_TEXT_FONT_SIZE) * stageHeight
      : 40 * zoom
    : 40 * zoom;

  function localPoint(clientX: number, clientY: number): Point {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return [0.5, 0.5];
    }
    return [
      clamp01((clientX - rect.left) / rect.width),
      clamp01((clientY - rect.top) / rect.height),
    ];
  }

  /**
   * Zoom around a point in the viewport, keeping the image point under the
   * pointer in place (Anki's Ctrl+wheel behavior).
   */
  function zoomAt(clientX: number, clientY: number, factor: number): void {
    const stage = stageRef.current;
    const viewport = viewportRef.current;
    const nextZoom = Math.min(5, Math.max(0.5, zoom * factor));
    if (nextZoom === zoom) {
      return;
    }
    if (!stage || !viewport) {
      setZoom(nextZoom);
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width === 0 || stageRect.height === 0) {
      setZoom(nextZoom);
      return;
    }
    const normX = clamp01((clientX - stageRect.left) / stageRect.width);
    const normY = clamp01((clientY - stageRect.top) / stageRect.height);
    setZoom(nextZoom);
    window.requestAnimationFrame(() => {
      const after = stageRef.current;
      const scroller = viewportRef.current;
      if (!after || !scroller) {
        return;
      }
      const rect = after.getBoundingClientRect();
      scroller.scrollLeft += rect.left + normX * rect.width - clientX;
      scroller.scrollTop += rect.top + normY * rect.height - clientY;
    });
  }

  function beginPan(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!(spaceRef.current || event.button === 1)) {
      return;
    }
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    rootRef.current?.focus();
    panRef.current = {
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>): void {
    const pan = panRef.current;
    const viewport = viewportRef.current;
    if (!pan || !viewport) {
      return;
    }
    viewport.scrollLeft = pan.left - (event.clientX - pan.x);
    viewport.scrollTop = pan.top - (event.clientY - pan.y);
  }

  function endPan(event: ReactPointerEvent<HTMLDivElement>): void {
    const viewport = viewportRef.current;
    if (viewport?.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
    panRef.current = null;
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

  function chooseTool(next: Tool): void {
    setTool(next);
    setPolygon([]);
    setTextDraft(null);
    setModeOpen(false);
    setAlignOpen(false);
    if (next === "fill") {
      setColorPickerOpen(true);
    }
  }

  function applyFill(shape: OcclusionShapeData): void {
    if (disabled) {
      return;
    }
    const ids = new Set(
      shape.group
        ? shapes
            .filter(
              (entry) =>
                entry.group === shape.group && !isAnnotationShape(entry),
            )
            .map((entry) => entry.id)
        : [shape.id],
    );
    const color = fillColor.toLowerCase();
    const changed = shapes.some(
      (entry) =>
        ids.has(entry.id) &&
        (entry.fill ?? document.maskColor).toLowerCase() !== color,
    );
    if (!changed) {
      return;
    }
    apply({
      ...document,
      shapes: document.shapes.map((entry) =>
        ids.has(entry.id) ? { ...entry, fill: color } : entry,
      ),
    });
  }

  function colorPickerStyle(): CSSProperties {
    const rect = fillButtonRef.current?.getBoundingClientRect();
    if (!rect || typeof window === "undefined") {
      return { position: "fixed", left: 16, top: 16 };
    }
    return {
      position: "fixed",
      left: Math.max(8, Math.min(rect.right + 8, window.innerWidth - 320)),
      top: Math.max(8, Math.min(rect.top, window.innerHeight - 436)),
    };
  }

  function groupSelectionIds(shape: OcclusionShapeData): string[] {
    if (!shape.group) {
      return [shape.id];
    }
    return shapes
      .filter(
        (entry) => entry.group === shape.group && !isAnnotationShape(entry),
      )
      .map((entry) => entry.id);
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
    const clickedIds = groupSelectionIds(shape);
    let nextSelected = selected;
    if (event.shiftKey) {
      const allSelected = clickedIds.every((id) => selected.includes(id));
      nextSelected = allSelected
        ? selected.filter((id) => !clickedIds.includes(id))
        : Array.from(new Set([...selected, ...clickedIds]));
      setSelected(nextSelected);
      return;
    }
    if (!clickedIds.every((id) => selected.includes(id))) {
      nextSelected = clickedIds;
      setSelected(nextSelected);
    }
    const originals = shapes
      .filter((entry) => nextSelected.includes(entry.id))
      .map(cloneShape);
    recordedRef.current = false;
    setGesture({ kind: "move", start: point, originals });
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
        (point[0] - center[0]) * rotationAspect,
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
    setModeOpen(false);
    setAlignOpen(false);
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
      setTextDraft({ id: null, point, value: "text" });
      return;
    }
    if (tool === "fill") {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "rect" || tool === "ellipse") {
      setGesture({
        kind: tool === "rect" ? "draw-rect" : "draw-ellipse",
        start: point,
        current: point,
      });
    }
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>): void {
    if (!gesture) {
      return;
    }
    if (!surfaceRef.current?.hasPointerCapture(event.pointerId)) {
      surfaceRef.current?.setPointerCapture(event.pointerId);
    }
    const point = localPoint(event.clientX, event.clientY);
    if (gesture.kind === "draw-rect" || gesture.kind === "draw-ellipse") {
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
        ? rotatePoint(point, gesture.center, -gesture.angle, rotationAspect)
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
        (point[0] - gesture.center[0]) * rotationAspect,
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
              fill: DEFAULT_MASK_COLOR,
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
        { id, kind: "polygon", group: null, points: polygon, fill: DEFAULT_MASK_COLOR },
      ],
    });
    setPolygon([]);
    setSelected([id]);
    setTool("select");
  }

  function defaultTextFontSize(): number {
    const fitHeight = zoom > 0 ? stageHeight / zoom : stageHeight;
    if (fitHeight <= 0) {
      return DEFAULT_TEXT_FONT_SIZE;
    }
    return Math.min(0.4, Math.max(0.005, 40 / fitHeight));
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
            {
              id,
              kind: "text",
              group: null,
              points: [textDraft.point],
              text: value,
              fontSize: defaultTextFontSize(),
            },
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
    const groupMap = new Map<string, string>();
    const copies = selectedShapes.map((shape) => {
      let group: string | null = null;
      if (shape.group) {
        group = groupMap.get(shape.group) ?? newOcclusionId();
        groupMap.set(shape.group, group);
      }
      return {
        ...cloneShape(shape),
        id: newOcclusionId(),
        group,
        points: shape.points.map(
          ([x, y]) => [clamp01(x + 0.02), clamp01(y + 0.02)] as Point,
        ),
      };
    });
    apply({ ...document, shapes: [...document.shapes, ...copies] });
    setSelected(copies.map((shape) => shape.id));
  }

  function selectAll(): void {
    setSelected(shapes.map((shape) => shape.id));
  }

  function toggleTranslucency(): void {
    apply({
      ...document,
      maskOpacity: document.maskOpacity < 0.99 ? 1 : 0.4,
    });
  }

  function alignSelection(edge: AlignEdge): void {
    if (!selectionBounds || selected.length === 0) {
      return;
    }
    // Anki aligns a single object to the canvas and a multi-selection to the
    // selection bounds, moving each object independently.
    const targets =
      selectedShapes.length === 1
        ? { x1: 0, y1: 0, x2: 1, y2: 1 }
        : selectionBounds;
    apply({
      ...document,
      shapes: document.shapes.map((shape) => {
        if (!selected.includes(shape.id)) {
          return shape;
        }
        const bounds = shapeBounds(shape, imageAspect);
        if (!bounds) {
          return shape;
        }
        let dx = 0;
        let dy = 0;
        switch (edge) {
          case "left":
            dx = targets.x1 - bounds.x1;
            break;
          case "hcenter":
            dx =
              (targets.x1 + targets.x2) / 2 - (bounds.x1 + bounds.x2) / 2;
            break;
          case "right":
            dx = targets.x2 - bounds.x2;
            break;
          case "top":
            dy = targets.y1 - bounds.y1;
            break;
          case "vcenter":
            dy =
              (targets.y1 + targets.y2) / 2 - (bounds.y1 + bounds.y2) / 2;
            break;
          case "bottom":
            dy = targets.y2 - bounds.y2;
            break;
        }
        return translateShape(shape, dx, dy);
      }),
    });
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
      setModeOpen(false);
      setAlignOpen(false);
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
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (plain && event.key === " ") {
      event.preventDefault();
      spaceRef.current = true;
      return;
    }
    if (plain && event.shiftKey) {
      const alignByKey: Record<string, AlignEdge> = {
        l: "left",
        h: "hcenter",
        r: "right",
        t: "top",
        v: "vcenter",
        b: "bottom",
      };
      const align = alignByKey[key];
      if (align) {
        event.preventDefault();
        alignSelection(align);
        return;
      }
    }
    if (plain && !event.shiftKey) {
      if (key === "g") {
        event.preventDefault();
        groupSelected();
        return;
      }
      if (key === "u") {
        event.preventDefault();
        ungroupSelected();
        return;
      }
      if (key === "a") {
        event.preventDefault();
        selectAll();
        return;
      }
      if (key === "d") {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (key === "l") {
        event.preventDefault();
        toggleTranslucency();
        return;
      }
      if (key === "[") {
        event.preventDefault();
        setZoom((value) => Math.max(0.5, value / 1.1));
        return;
      }
      if (key === "]") {
        event.preventDefault();
        setZoom((value) => Math.min(5, value * 1.1));
        return;
      }
      if (key === "f") {
        event.preventDefault();
        setZoom(1);
        return;
      }
    }
    if (entry && plain && !event.shiftKey) {
      event.preventDefault();
      chooseTool(entry.tool);
    }
  }

  async function uploadImageFiles(chosen: File[]): Promise<void> {
    const { accepted, rejected } = pickMediaFiles(chosen, {
      allowVideo: false,
      allowAudio: false,
    });
    const file = accepted[0];
    if (!file) {
      setError(
        mediaRejectionHint(rejected, {
          allowVideo: false,
          allowAudio: false,
        }) ?? "Choose a PNG, JPEG, WebP, or SVG image up to 10 MB.",
      );
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const uploaded = await client.uploadMedia(file);
      media?.putLocal(uploaded.media_id, file, uploaded.mime_type);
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

  const draftShape: OcclusionShapeData | null =
    gesture && (gesture.kind === "draw-rect" || gesture.kind === "draw-ellipse")
      ? {
          id: "draft",
          kind: gesture.kind === "draw-rect" ? "rect" : "ellipse",
          points: [gesture.start, gesture.current],
        }
      : null;

  return (
    <div
      className={[styles.editor, visible ? "" : styles.hidden]
        .filter(Boolean)
        .join(" ")}
      data-testid="image-occlusion-editor"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (event.key === " ") {
          spaceRef.current = false;
        }
      }}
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
      <div className={styles.workspace}>
        <div className={styles.toolRail} role="toolbar" aria-label="Mask tools">
          {TOOLS.map((entry) => (
            <button
              key={entry.tool}
              type="button"
              ref={entry.tool === "fill" ? fillButtonRef : undefined}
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
              onClick={() => chooseTool(entry.tool)}
            >
              {entry.tool === "fill" ? (
                <span
                  className={styles.fillToolIcon}
                  style={{ "--fill-color": fillColor } as CSSProperties}
                >
                  <MdiIcon path={entry.icon} />
                </span>
              ) : (
                <MdiIcon path={entry.icon} />
              )}
            </button>
          ))}
        </div>

        <div className={styles.main}>
          <div className={styles.topBar} role="toolbar" aria-label="Mask actions">
            <div className={styles.barGroup}>
              <button
                type="button"
                className={[styles.iconButton, modeOpen ? styles.activeButton : ""]
                  .filter(Boolean)
                  .join(" ")}
                aria-label="Image occlusion mode"
                aria-haspopup="menu"
                aria-expanded={modeOpen}
                title="Image Occlusion Mode"
                onClick={() => {
                  setModeOpen((value) => !value);
                  setAlignOpen(false);
                }}
              >
                <MdiIcon
                  path={
                    document.mode === "hide_one_guess_one"
                      ? mdiSquare
                      : mdiViewDashboard
                  }
                />
              </button>
              {modeOpen ? (
                <div
                  className={styles.menu}
                  role="menu"
                  aria-label="Image occlusion mode"
                >
                  {(
                    Object.entries(OCCLUSION_MODE_LABELS) as Array<
                      [OcclusionMode, string]
                    >
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={document.mode === value}
                      className={[
                        styles.menuItem,
                        document.mode === value ? styles.menuActive : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => {
                        setModeOpen(false);
                        apply({ ...document, mode: value });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className={styles.barGroup}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Undo"
                title="Undo (Ctrl+Z)"
                disabled={disabled || history.length === 0}
                onClick={undo}
              >
                <MdiIcon path={mdiUndo} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Redo"
                title="Redo (Ctrl+Y)"
                disabled={disabled || future.length === 0}
                onClick={redo}
              >
                <MdiIcon path={mdiRedo} />
              </button>
            </div>
            <div className={styles.barGroup}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Zoom out"
                title="Zoom Out ([)"
                disabled={zoom <= 0.5}
                onClick={() => setZoom((value) => Math.max(0.5, value / 1.1))}
              >
                <MdiIcon path={mdiMagnifyMinus} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Zoom in"
                title="Zoom In (])"
                disabled={zoom >= 5}
                onClick={() => setZoom((value) => Math.min(5, value * 1.1))}
              >
                <MdiIcon path={mdiMagnifyPlus} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Reset zoom"
                title="Reset Zoom (F)"
                onClick={() => setZoom(1)}
              >
                <MdiIcon path={mdiMagnifyScan} />
              </button>
            </div>
            <div className={styles.barGroup}>
              <button
                type="button"
                className={[
                  styles.iconButton,
                  document.maskOpacity < 0.99 ? styles.activeButton : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-label="Toggle translucency"
                aria-pressed={document.maskOpacity < 0.99}
                title="Toggle Translucency (L)"
                onClick={toggleTranslucency}
              >
                <MdiIcon path={mdiEye} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Delete selected"
                title="Delete (Delete)"
                disabled={disabled || selected.length === 0}
                onClick={deleteSelected}
              >
                <MdiIcon path={mdiDeleteOutline} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Duplicate selected"
                title="Duplicate (D)"
                disabled={disabled || selected.length === 0}
                onClick={duplicateSelected}
              >
                <MdiIcon path={mdiContentCopy} />
              </button>
            </div>
            <div className={styles.barGroup}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Group selected"
                title="Group Selection (G)"
                disabled={disabled || selected.length < 2}
                onClick={groupSelected}
              >
                <MdiIcon path={mdiGroup} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Ungroup selected"
                title="Ungroup Selection (U)"
                disabled={disabled || selected.length === 0}
                onClick={ungroupSelected}
              >
                <MdiIcon path={mdiUngroup} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Select all"
                title="Select All (A)"
                disabled={disabled || shapes.length === 0}
                onClick={selectAll}
              >
                <MdiIcon path={mdiSelectAll} />
              </button>
              <button
                type="button"
                className={[styles.iconButton, alignOpen ? styles.activeButton : ""]
                  .filter(Boolean)
                  .join(" ")}
                aria-label="Alignment"
                aria-haspopup="menu"
                aria-expanded={alignOpen}
                title="Alignment"
                disabled={disabled || selected.length === 0}
                onClick={() => {
                  setAlignOpen((value) => !value);
                  setModeOpen(false);
                }}
              >
                <MdiIcon path={mdiFormatAlignCenter} />
              </button>
              {alignOpen ? (
                <div
                  className={`${styles.menu} ${styles.alignMenu}`}
                  role="menu"
                  aria-label="Alignment"
                >
                  {ALIGN_ACTIONS.map((entry) => (
                    <button
                      key={entry.edge}
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      title={`${entry.label} (${entry.key})`}
                      onClick={() => {
                        setAlignOpen(false);
                        alignSelection(entry.edge);
                      }}
                    >
                      <MdiIcon path={entry.icon} />
                      <span>{entry.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <HelpButton
              topic="note-editor"
              subject="Image Occlusion"
              hint="Draw masks, group shapes, set colors and text, zoom, and undo in the mask editor."
            />
          </div>
          {mediaId ? (
            <div
              className={styles.canvasViewport}
              data-testid="occlusion-canvas-viewport"
              ref={viewportRef}
              onPointerDownCapture={beginPan}
              onPointerMove={movePan}
              onPointerUp={endPan}
              onPointerCancel={endPan}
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
                ref={stageRef}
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
                  data-tool={tool}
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
                  {masks.map((shape) => (
                    <g
                      key={shape.id}
                      className={[
                        styles.shape,
                        selected.includes(shape.id) ? styles.shapeSelected : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-shape-id={shape.id}
                      data-group={shape.group ?? undefined}
                      data-fill={shape.fill ?? document.maskColor}
                      data-selected={
                        selected.includes(shape.id) ? "true" : undefined
                      }
                      transform={rotationTransform(shape, rotationAspect)}
                      style={{
                        fill: shape.fill ?? document.maskColor,
                        fillOpacity: document.maskOpacity,
                        stroke: "#212121",
                        pointerEvents:
                          tool === "select" || tool === "fill"
                            ? "auto"
                            : "none",
                      }}
                      onPointerDown={(event) => {
                        if (tool === "fill") {
                          applyFill(shape);
                          setColorPickerOpen(false);
                          return;
                        }
                        startMove(event, shape);
                      }}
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
                        transform={rotationTransform(shape, rotationAspect)}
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
                        transform={rotationTransform(shape, rotationAspect)}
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
                        fontSize: `${(shape.fontSize ?? DEFAULT_TEXT_FONT_SIZE) * stageHeight}px`,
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
                  <textarea
                    className={styles.textInput}
                    style={{
                      left: `${textDraft.point[0] * 100}%`,
                      top: `${textDraft.point[1] * 100}%`,
                      width: `${textDraftCols + 1}ch`,
                      fontSize: `${textDraftFontSize}px`,
                    }}
                    rows={textDraftRows}
                    autoFocus
                    onFocus={(event) => event.currentTarget.select()}
                    value={textDraft.value}
                    placeholder="Text"
                    aria-label="Annotation text"
                    onChange={(event) =>
                      setTextDraft({ ...textDraft, value: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        (event.ctrlKey || event.metaKey)
                      ) {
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
            <div
              className={styles.dropzone}
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  inputRef.current?.click();
                }
              }}
            >
              <p>Choose a PNG, JPEG, WebP, or SVG image to start masking.</p>
            </div>
          )}
          {uploading ? <p className={styles.hint}>Uploading image…</p> : null}
          {error ? <p className={styles.error}>{error}</p> : null}
        </div>
      </div>
      </div>

      {colorPickerOpen ? (
        <ImageOcclusionColorPicker
          color={fillColor}
          onChange={setFillColor}
          onClose={() => setColorPickerOpen(false)}
          style={colorPickerStyle()}
        />
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className={styles.fileInput}
        data-testid="occlusion-image-input"
        tabIndex={-1}
        onChange={(event) => void handleFiles(event)}
      />
    </div>
  );
}

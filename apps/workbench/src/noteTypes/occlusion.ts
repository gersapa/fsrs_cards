import type { components, NoteTypeOut } from "@fsrs-cards/api-client";

type SessionOcclusionOut = components["schemas"]["SessionOcclusionOut"];

/** Client-side Image Occlusion document helpers shared by editor and previews. */

export type OcclusionMode =
  | "hide_all_guess_one"
  | "hide_one_guess_one"
  | "hide_all_reveal_all";

export type OcclusionShapeKind =
  | "rect"
  | "ellipse"
  | "polygon"
  | "freehand"
  | "text"
  | "arrow";

export interface OcclusionShapeData {
  id: string;
  kind: OcclusionShapeKind;
  group?: string | null;
  points: [number, number][];
  text?: string | null;
  /** Clockwise rotation in degrees around the shape's bounding-box center. */
  angle?: number;
  /** Per-mask fill; falls back to the document's mask color when absent. */
  fill?: string | null;
  /** Text font size as a fraction of the image height. */
  fontSize?: number;
}

export interface OcclusionDocumentData {
  version: 1;
  mode: OcclusionMode;
  shapes: OcclusionShapeData[];
  maskColor: string;
  maskOpacity: number;
}

/** Text and arrows render on the card but never create cards. */
export const ANNOTATION_KINDS: ReadonlySet<OcclusionShapeKind> = new Set([
  "text",
  "arrow",
]);

export function isAnnotationShape(shape: OcclusionShapeData): boolean {
  return ANNOTATION_KINDS.has(shape.kind);
}

export const DEFAULT_MASK_COLOR = "#ffeba2";
export const DEFAULT_MASK_OPACITY = 1;
export const DEFAULT_TEXT_FONT_SIZE = 0.05;

/** The renderable view used by `OcclusionCard` and previews. */
export interface OcclusionView {
  mediaId: string;
  imageAlt: string;
  mode: OcclusionMode;
  /** Empty means the whole image (`hide_all_reveal_all`). */
  targetGroup: string;
  shapes: OcclusionShapeData[];
  header: string;
  backExtra: string;
  maskColor: string;
  maskOpacity: number;
}

export const OCCLUSION_MODE_LABELS: Record<OcclusionMode, string> = {
  hide_all_guess_one: "Hide all, guess one",
  hide_one_guess_one: "Hide one, guess one",
  hide_all_reveal_all: "Hide all, reveal all",
};

const MODES: OcclusionMode[] = [
  "hide_all_guess_one",
  "hide_one_guess_one",
  "hide_all_reveal_all",
];

const SHAPE_KINDS: OcclusionShapeKind[] = [
  "rect",
  "ellipse",
  "polygon",
  "freehand",
  "text",
  "arrow",
];
const MASK_COLOR = /^#[0-9a-fA-F]{6}$/;

const MEDIA_ID = /media:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/;
const MEDIA_ALT = /!\[([^\]]*)\]\(\s*media:/;

export function newOcclusionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `shape-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

export function emptyOcclusionDocument(): OcclusionDocumentData {
  return {
    version: 1,
    mode: "hide_all_guess_one",
    shapes: [],
    maskColor: DEFAULT_MASK_COLOR,
    maskOpacity: DEFAULT_MASK_OPACITY,
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampPoint(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) {
    return null;
  }
  const [x, y] = value;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return null;
  }
  return [clamp01(x), clamp01(y)];
}

export function normalizeAngle(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return ((value % 360) + 360) % 360;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function normalizeFill(value: unknown): string | null {
  if (typeof value !== "string" || !HEX_COLOR.test(value)) {
    return null;
  }
  return value.toLowerCase();
}

export function normalizeFontSize(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0.001 ||
    value > 1
  ) {
    return null;
  }
  return value;
}

export function normalizeShape(value: unknown): OcclusionShapeData | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const kind = record.kind;
  if (!id || !SHAPE_KINDS.includes(kind as OcclusionShapeKind)) {
    return null;
  }
  const points = Array.isArray(record.points)
    ? record.points
        .map(clampPoint)
        .filter((point): point is [number, number] => point !== null)
    : [];
  if (points.length === 0) {
    return null;
  }
  const group =
    typeof record.group === "string" && record.group.trim()
      ? record.group.trim()
      : null;
  const text =
    typeof record.text === "string" && record.text.trim()
      ? record.text.trim()
      : null;
  const fill = normalizeFill(record.fill);
  const fontSize = normalizeFontSize(record.font_size);
  return {
    id,
    kind: kind as OcclusionShapeKind,
    group,
    points,
    angle: normalizeAngle(record.angle),
    ...(fill ? { fill } : {}),
    ...(kind === "text" && fontSize !== null ? { fontSize } : {}),
    ...(kind === "text" ? { text } : {}),
  };
}

export function parseOcclusion(raw: string): OcclusionDocumentData | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) {
      return null;
    }
    const record = data as Record<string, unknown>;
    const mode = MODES.includes(record.mode as OcclusionMode)
      ? (record.mode as OcclusionMode)
      : "hide_all_guess_one";
    const rawShapes = Array.isArray(record.shapes) ? record.shapes : [];
    const shapes = rawShapes
      .map(normalizeShape)
      .filter((shape): shape is OcclusionShapeData => shape !== null);
    const maskColor =
      typeof record.mask_color === "string" &&
      MASK_COLOR.test(record.mask_color)
        ? record.mask_color
        : DEFAULT_MASK_COLOR;
    const rawOpacity = record.mask_opacity;
    const maskOpacity =
      typeof rawOpacity === "number" &&
      Number.isFinite(rawOpacity) &&
      rawOpacity >= 0 &&
      rawOpacity <= 1
        ? rawOpacity
        : DEFAULT_MASK_OPACITY;
    return {
      version: 1,
      mode,
      shapes,
      maskColor,
      maskOpacity,
    };
  } catch {
    return null;
  }
}

export function serializeOcclusion(document: OcclusionDocumentData): string {
  return JSON.stringify({
    version: 1,
    mode: document.mode,
    mask_color: document.maskColor,
    mask_opacity: document.maskOpacity,
    shapes: document.shapes.map((shape) => ({
      id: shape.id,
      kind: shape.kind,
      group: shape.group ?? null,
      points: shape.points,
      angle: shape.angle ?? 0,
      ...(shape.fill ? { fill: shape.fill } : {}),
      ...(shape.kind === "text" && shape.fontSize !== undefined
        ? { font_size: shape.fontSize }
        : {}),
      ...(shape.kind === "text" ? { text: shape.text ?? "" } : {}),
    })),
  });
}

export function shapeTargetGroup(shape: OcclusionShapeData): string {
  return shape.group ?? shape.id;
}

export function occlusionCardGroups(
  document: OcclusionDocumentData,
): string[] {
  if (document.mode === "hide_all_reveal_all") {
    return [""];
  }
  const groups: string[] = [];
  for (const shape of document.shapes) {
    if (isAnnotationShape(shape)) {
      continue;
    }
    const group = shapeTargetGroup(shape);
    if (!groups.includes(group)) {
      groups.push(group);
    }
  }
  return groups;
}

export function occlusionShapesForGroup(
  document: OcclusionDocumentData,
  group: string,
): OcclusionShapeData[] {
  return document.shapes.filter((shape) => {
    if (isAnnotationShape(shape)) {
      return false;
    }
    return group === "" || shapeTargetGroup(shape) === group;
  });
}

export function occlusionMediaId(text: string): string {
  return MEDIA_ID.exec(text)?.[1] ?? "";
}

export function occlusionImageAlt(text: string): string {
  return MEDIA_ALT.exec(text)?.[1]?.trim() ?? "";
}

/** The occlusion field and template bindings for an Image Occlusion type. */
export function occlusionSpecOf(noteType: NoteTypeOut | undefined): {
  occlusionField: string;
  imageField: string;
  headerField: string;
  extraField: string;
  cardField: string;
} | null {
  const template = noteType?.templates.find(
    (entry) => entry.render.kind === "image_occlusion",
  );
  if (!template) {
    return null;
  }
  return {
    occlusionField: String(template.render.field ?? "occlusion"),
    imageField: String(template.render.image_field ?? "image"),
    headerField: String(template.render.header_field ?? "header"),
    extraField: String(template.render.extra_field ?? "back_extra"),
    cardField: String(template.render.field ?? "occlusion"),
  };
}

export function occlusionViewFromContent(
  content: SessionOcclusionOut | null | undefined,
): OcclusionView | null {
  if (!content) {
    return null;
  }
  return {
    mediaId: content.media_id,
    imageAlt: content.image_alt,
    mode: content.mode as OcclusionMode,
    targetGroup: content.target_group,
    shapes: content.shapes.map((shape) => {
      const fill = normalizeFill(shape.fill);
      const fontSize = normalizeFontSize(shape.font_size);
      return {
        id: shape.shape_id,
        kind: shape.kind as OcclusionShapeKind,
        group: shape.group_id,
        points: shape.points.map(
          (point) =>
            [clamp01(point[0]), clamp01(point[1])] as [number, number],
        ),
        text: shape.text ?? null,
        angle: normalizeAngle(shape.angle),
        ...(fill ? { fill } : {}),
        ...(fontSize !== null ? { fontSize } : {}),
      };
    }),
    header: content.header,
    backExtra: content.back_extra,
    maskColor: content.mask_color || DEFAULT_MASK_COLOR,
    maskOpacity:
      typeof content.mask_opacity === "number"
        ? content.mask_opacity
        : DEFAULT_MASK_OPACITY,
  };
}

/**
 * Build the renderable view from note fields for editor and browser previews.
 * Mirrors the server's group ordering and target selection.
 */
export function occlusionViewFromFields(
  noteType: NoteTypeOut | undefined,
  fields: Record<string, string>,
  ordinal: number,
): OcclusionView | null {
  const spec = occlusionSpecOf(noteType);
  if (!spec) {
    return null;
  }
  const document = parseOcclusion(fields[spec.occlusionField] ?? "");
  if (!document) {
    return null;
  }
  const groups = occlusionCardGroups(document);
  const target =
    document.mode === "hide_all_reveal_all"
      ? ""
      : (groups[ordinal] ?? groups[0] ?? "");
  const image = fields[spec.imageField] ?? "";
  return {
    mediaId: occlusionMediaId(image),
    imageAlt: occlusionImageAlt(image),
    mode: document.mode,
    targetGroup: target,
    shapes: document.shapes,
    header: (fields[spec.headerField] ?? "").trim(),
    backExtra: (fields[spec.extraField] ?? "").trim(),
    maskColor: document.maskColor,
    maskOpacity: document.maskOpacity,
  };
}

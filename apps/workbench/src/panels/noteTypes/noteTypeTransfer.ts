import type { NoteTypeImportInspectOut } from "@fsrs-cards/api-client";

import { safeFileBase } from "../../shell/safeFileBase";

export const KIND_LABELS: Record<string, string> = {
  basic: "Basic",
  cloze: "Cloze",
  multiple_choice: "Multiple Choice",
  image_occlusion: "Image Occlusion",
};

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

export function noteTypeExportFileName(name: string): string {
  return `${safeFileBase(name)}.fsznt`;
}

export function importPreviewSummary(
  preview: Pick<
    NoteTypeImportInspectOut,
    "kind" | "field_count" | "template_count"
  >,
): string {
  const fields = `${preview.field_count} field${
    preview.field_count === 1 ? "" : "s"
  }`;
  const templates = `${preview.template_count} card type${
    preview.template_count === 1 ? "" : "s"
  }`;
  return `${kindLabel(preview.kind)} · ${fields} · ${templates}`;
}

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

function dateStamp(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}${month}${day}`;
}

export function noteTypeExportFileName(
  name: string,
  profileName = "default",
  date = new Date(),
): string {
  return (
    `${dateStamp(date)}_${safeFileBase(name)}_` +
    `${safeFileBase(profileName.trim() || "default")}.fsznt`
  );
}

/** The folder part of a desktop save path, or "" when there is no separator. */
export function parentFolder(path: string): string {
  const index = Math.max(
    path.lastIndexOf("\\"),
    path.lastIndexOf("/"),
  );
  return index > 0 ? path.slice(0, index) : "";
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

import type { FszInspectOut } from "@fsrs-cards/api-client";

export const FSZD_SET_SUFFIX = ".fszd-set.json";
export const FSZD_SET_FORMAT = "fsrs-cards-archive-set";
export const MAX_SET_MANIFEST_BYTES = 1024 * 1024;
export const MAX_SET_PARTS = 99;

export interface FszdSetPart {
  name: string;
  size: number;
  sha256?: string;
  notes?: number;
  cards?: number;
  review_logs?: number;
  media_count?: number;
  media_bytes?: number;
}

export interface FszdSetManifest {
  format: typeof FSZD_SET_FORMAT;
  format_version: number;
  archive_name: string;
  mode?: "full" | "fresh";
  schema_version?: number;
  part_size: number;
  part_count: number;
  parts: FszdSetPart[];
  total_notes?: number;
  total_media?: number;
  total_bytes?: number;
  set_sha256?: string;
}

export type FszdSelection =
  | {
      kind: "set";
      manifest: FszdSetManifest | null;
      manifestFile: File;
      parts: File[];
      extras: File[];
      errors: string[];
      warnings: string[];
    }
  | {
      kind: "files";
      files: File[];
      errors: string[];
      warnings: string[];
    };

export interface FszdPartStatus {
  name: string;
  size: number;
  notes: number;
  mediaCount: number;
  mediaBytes: number;
  state: "pending" | "ok" | "error";
  error?: string;
}

export interface FszdInspectEntry {
  file: File;
  preview?: FszInspectOut;
  error?: string;
}

export interface FszdAggregate {
  preview: FszInspectOut;
  parts: FszdPartStatus[];
  errors: string[];
}

const SHA256 = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    Number.isFinite(value)
  );
}

export function isFszdSetManifestName(name: string): boolean {
  return name.toLowerCase().endsWith(FSZD_SET_SUFFIX);
}

export function parseFszdSetManifest(
  text: string,
  size?: number,
): FszdSetManifest {
  if (size !== undefined && size > MAX_SET_MANIFEST_BYTES) {
    throw new Error("The set manifest is larger than 1 MiB.");
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("The set manifest is not valid JSON.");
  }
  if (!isRecord(payload)) {
    throw new Error("The set manifest must be a JSON object.");
  }
  if (payload.format !== FSZD_SET_FORMAT) {
    throw new Error("This file is not a deck archive set manifest.");
  }
  if (
    typeof payload.format_version !== "number" ||
    !Number.isInteger(payload.format_version) ||
    payload.format_version !== 1
  ) {
    throw new Error("Unsupported deck archive set version.");
  }
  if (
    typeof payload.archive_name !== "string" ||
    payload.archive_name.trim() === "" ||
    payload.archive_name.length > 255
  ) {
    throw new Error("The set manifest must name the archive.");
  }
  if (!nonNegativeInteger(payload.part_size) || payload.part_size <= 0) {
    throw new Error("The set manifest has an invalid part_size.");
  }
  if (!Array.isArray(payload.parts)) {
    throw new Error("The set manifest has no parts list.");
  }
  if (payload.parts.length === 0 || payload.parts.length > MAX_SET_PARTS) {
    throw new Error(`The set must list between 1 and ${MAX_SET_PARTS} parts.`);
  }
  const names = new Set<string>();
  const parts: FszdSetPart[] = payload.parts.map((raw, index) => {
    if (!isRecord(raw)) {
      throw new Error(`Set part ${index + 1} is not an object.`);
    }
    const name = raw.name;
    if (
      typeof name !== "string" ||
      name === "" ||
      name.includes("/") ||
      name.includes("\\") ||
      name !== name.trim() ||
      !name.toLowerCase().endsWith(".fszd")
    ) {
      throw new Error(`Set part ${index + 1} has an invalid file name.`);
    }
    if (names.has(name)) {
      throw new Error(`The set lists "${name}" more than once.`);
    }
    names.add(name);
    if (!nonNegativeInteger(raw.size) || raw.size <= 0) {
      throw new Error(`Set part "${name}" has an invalid size.`);
    }
    if (raw.sha256 !== undefined && (typeof raw.sha256 !== "string" || !SHA256.test(raw.sha256))) {
      throw new Error(`Set part "${name}" has an invalid SHA-256.`);
    }
    return {
      name,
      size: raw.size,
      sha256: typeof raw.sha256 === "string" ? raw.sha256 : undefined,
      notes: nonNegativeInteger(raw.notes) ? raw.notes : undefined,
      cards: nonNegativeInteger(raw.cards) ? raw.cards : undefined,
      review_logs: nonNegativeInteger(raw.review_logs)
        ? raw.review_logs
        : undefined,
      media_count: nonNegativeInteger(raw.media_count)
        ? raw.media_count
        : undefined,
      media_bytes: nonNegativeInteger(raw.media_bytes)
        ? raw.media_bytes
        : undefined,
    };
  });
  if (payload.part_count !== undefined && payload.part_count !== parts.length) {
    throw new Error("The manifest part_count does not match its parts.");
  }
  return {
    format: FSZD_SET_FORMAT,
    format_version: 1,
    archive_name: payload.archive_name.trim(),
    mode:
      payload.mode === "full" || payload.mode === "fresh"
        ? payload.mode
        : undefined,
    schema_version: nonNegativeInteger(payload.schema_version)
      ? payload.schema_version
      : undefined,
    part_size: payload.part_size,
    part_count: parts.length,
    parts,
    total_notes: nonNegativeInteger(payload.total_notes)
      ? payload.total_notes
      : undefined,
    total_media: nonNegativeInteger(payload.total_media)
      ? payload.total_media
      : undefined,
    total_bytes: nonNegativeInteger(payload.total_bytes)
      ? payload.total_bytes
      : undefined,
    set_sha256:
      typeof payload.set_sha256 === "string" ? payload.set_sha256 : undefined,
  };
}

export async function detectFszdSelection(
  files: readonly File[],
): Promise<FszdSelection> {
  const manifests = files.filter((file) =>
    isFszdSetManifestName(file.name),
  );
  const archives = files.filter(
    (file) =>
      !isFszdSetManifestName(file.name) &&
      file.name.toLowerCase().endsWith(".fszd"),
  );
  const ignored = files.filter(
    (file) =>
      !isFszdSetManifestName(file.name) &&
      !file.name.toLowerCase().endsWith(".fszd"),
  );
  const warnings =
    ignored.length > 0
      ? [`Ignored ${ignored.length} file(s) that are not .fszd archives.`]
      : [];
  if (manifests.length === 0) {
    return {
      kind: "files",
      files: archives,
      errors:
        archives.length === 0
          ? ["Choose at least one .fszd archive."]
          : [],
      warnings,
    };
  }
  const manifestFile = manifests[0]!;
  if (manifests.length > 1) {
    return {
      kind: "set",
      manifest: null,
      manifestFile,
      parts: [],
      extras: archives,
      errors: ["Select only one .fszd-set.json manifest at a time."],
      warnings,
    };
  }
  let manifest: FszdSetManifest;
  try {
    manifest = parseFszdSetManifest(
      await manifestFile.text(),
      manifestFile.size,
    );
  } catch (caught) {
    return {
      kind: "set",
      manifest: null,
      manifestFile,
      parts: [],
      extras: archives,
      errors: [
        caught instanceof Error
          ? caught.message
          : "The set manifest could not be read.",
      ],
      warnings,
    };
  }
  const byName = new Map(archives.map((file) => [file.name, file]));
  const errors: string[] = [];
  const parts: File[] = [];
  for (const part of manifest.parts) {
    const file = byName.get(part.name);
    if (!file) {
      errors.push(`Missing set part "${part.name}".`);
      continue;
    }
    if (file.size !== part.size) {
      errors.push(
        `"${part.name}" has ${file.size.toLocaleString()} bytes; the manifest expects ${part.size.toLocaleString()}.`,
      );
    }
    parts.push(file);
  }
  const expected = new Set(manifest.parts.map((part) => part.name));
  const extras = archives.filter((file) => !expected.has(file.name));
  if (extras.length > 0) {
    warnings.push(
      `Ignored ${extras.length} file(s) not listed in the set manifest.`,
    );
  }
  return {
    kind: "set",
    manifest,
    manifestFile,
    parts,
    extras,
    errors,
    warnings,
  };
}

function emptyPreview(): FszInspectOut {
  return {
    format: "fszd",
    format_version: 1,
    schema_version: 0,
    exported_at: "",
    mode: "full",
    kind: "deck",
    scope: null,
    counts: {},
    media_included: true,
    media_count: 0,
    media_bytes: 0,
    container_size: 0,
    can_restore: false,
    sections: [],
    notes_preview: [],
    warnings: [],
  };
}

export function aggregateFszdInspects(
  entries: readonly FszdInspectEntry[],
): FszdAggregate {
  const preview = emptyPreview();
  preview.counts = {};
  preview.notes_preview = [];
  preview.warnings = [];
  const parts: FszdPartStatus[] = [];
  const errors: string[] = [];
  for (const entry of entries) {
    if (!entry.preview) {
      parts.push({
        name: entry.file.name,
        size: entry.file.size,
        notes: 0,
        mediaCount: 0,
        mediaBytes: 0,
        state: "error",
        error: entry.error ?? "Could not inspect this part.",
      });
      errors.push(`[${entry.file.name}] ${entry.error ?? "inspect failed"}`);
      continue;
    }
    const item = entry.preview;
    preview.container_size += item.container_size;
    preview.media_count += item.media_count;
    preview.media_bytes += item.media_bytes;
    preview.media_included = preview.media_included && item.media_included;
    preview.can_restore = preview.can_restore || item.can_restore;
    for (const [key, value] of Object.entries(item.counts ?? {})) {
      preview.counts![key] = (preview.counts![key] ?? 0) + value;
    }
    if (!preview.exported_at) {
      preview.exported_at = item.exported_at;
      preview.format_version = item.format_version;
      preview.schema_version = item.schema_version;
      preview.mode = item.mode;
      preview.kind = item.kind;
      preview.scope = item.scope;
    }
    preview.notes_preview!.push(
      ...(item.notes_preview ?? []).slice(0, 5),
    );
    preview.warnings!.push(
      ...(item.warnings ?? []).map(
        (warning) => `[${entry.file.name}] ${warning}`,
      ),
    );
    parts.push({
      name: entry.file.name,
      size: entry.file.size,
      notes: item.counts?.notes ?? 0,
      mediaCount: item.media_count,
      mediaBytes: item.media_bytes,
      state: "ok",
    });
  }
  preview.notes_preview = preview.notes_preview!.slice(0, 5);
  return { preview, parts, errors };
}

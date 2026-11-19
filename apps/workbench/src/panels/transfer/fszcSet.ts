import type { FszcInspectOut } from "@fsrs-cards/api-client";

type FszcRecordIssue = NonNullable<FszcInspectOut["errors"]>[number];

export const FSZC_SET_SUFFIX = ".fszc-set.json";
export const MAX_SET_MANIFEST_BYTES = 1024 * 1024;
export const MAX_SET_PARTS = 99;

export interface FszcSetPart {
  name: string;
  size: number;
  sha256: string;
  record_count?: number;
  media_count?: number;
  media_bytes?: number;
}

export interface FszcSetManifest {
  format: "fsrs-cards-container-set";
  format_version: number;
  container_name: string;
  note_type?: string;
  created_at?: string;
  part_size: number;
  part_count: number;
  total_records?: number;
  total_media?: number;
  total_bytes?: number;
  parts: FszcSetPart[];
  set_sha256?: string;
  generator?: string;
}

export interface FszcSetSelection {
  kind: "set";
  /** Null when the manifest is missing, unreadable, or invalid. */
  manifest: FszcSetManifest | null;
  manifestFile: File;
  /** Present parts in manifest order. */
  parts: File[];
  extras: File[];
  errors: string[];
  warnings: string[];
}

export interface FszcContainersSelection {
  kind: "containers";
  files: File[];
  errors: string[];
  warnings: string[];
}

export type FszcSelection = FszcSetSelection | FszcContainersSelection;

export interface FszcPartStatus {
  name: string;
  size: number;
  recordCount: number;
  mediaCount: number;
  mediaBytes: number;
  state: "pending" | "ok" | "error";
  error?: string;
}

export interface FszcInspectSuccess {
  file: File;
  preview: FszcInspectOut;
}

export interface FszcInspectFailure {
  file: File;
  error: string;
}

export type FszcInspectEntry = FszcInspectSuccess | FszcInspectFailure;

export interface FszcAggregate {
  preview: FszcInspectOut;
  parts: FszcPartStatus[];
  /** Whole-part inspection failures, labelled by part name. */
  errors: string[];
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    Number.isFinite(value)
  );
}

export function isFszcSetManifestName(name: string): boolean {
  return name.toLowerCase().endsWith(FSZC_SET_SUFFIX);
}

export function parseFszcSetManifest(
  text: string,
  size?: number,
): FszcSetManifest {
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
  if (payload.format !== "fsrs-cards-container-set") {
    throw new Error("This file is not an FSZC set manifest.");
  }
  if (
    typeof payload.format_version !== "number" ||
    !Number.isInteger(payload.format_version)
  ) {
    throw new Error("The set manifest has no numeric format_version.");
  }
  if (payload.format_version > 1) {
    throw new Error(
      "This set manifest was written by a newer version of the app.",
    );
  }
  if (payload.format_version !== 1) {
    throw new Error("Unsupported set manifest version.");
  }
  if (
    typeof payload.container_name !== "string" ||
    payload.container_name.trim() === "" ||
    payload.container_name.length > 255
  ) {
    throw new Error("The set manifest must name the container.");
  }
  if (!positiveInteger(payload.part_size) || payload.part_size <= 0) {
    throw new Error("The set manifest has an invalid part_size.");
  }
  if (!Array.isArray(payload.parts)) {
    throw new Error("The set manifest has no parts list.");
  }
  if (payload.parts.length === 0 || payload.parts.length > MAX_SET_PARTS) {
    throw new Error(
      `The set manifest must list between 1 and ${MAX_SET_PARTS} parts.`,
    );
  }
  const names = new Set<string>();
  const parts: FszcSetPart[] = payload.parts.map((raw, index) => {
    if (!isRecord(raw)) {
      throw new Error(`Set part ${index + 1} is not an object.`);
    }
    const name = raw.name;
    if (
      typeof name !== "string" ||
      name === "" ||
      name.includes("/") ||
      name.includes("\\") ||
      name !== name.trim()
    ) {
      throw new Error(`Set part ${index + 1} has an invalid file name.`);
    }
    if (names.has(name)) {
      throw new Error(`The set lists "${name}" more than once.`);
    }
    names.add(name);
    if (!positiveInteger(raw.size) || raw.size <= 0) {
      throw new Error(`Set part "${name}" has an invalid size.`);
    }
    if (raw.sha256 !== undefined) {
      if (
        typeof raw.sha256 !== "string" ||
        !SHA256_PATTERN.test(raw.sha256)
      ) {
        throw new Error(`Set part "${name}" has an invalid SHA-256.`);
      }
    }
    for (const key of ["record_count", "media_count", "media_bytes"] as const) {
      if (raw[key] !== undefined && !positiveInteger(raw[key])) {
        throw new Error(`Set part "${name}" has an invalid ${key}.`);
      }
    }
    return {
      name,
      size: raw.size,
      sha256:
        typeof raw.sha256 === "string" ? raw.sha256 : "0".repeat(64),
      record_count:
        typeof raw.record_count === "number" ? raw.record_count : undefined,
      media_count:
        typeof raw.media_count === "number" ? raw.media_count : undefined,
      media_bytes:
        typeof raw.media_bytes === "number" ? raw.media_bytes : undefined,
    };
  });
  const partCount = payload.part_count;
  if (partCount !== undefined && partCount !== parts.length) {
    throw new Error(
      "The set manifest's part_count does not match its parts list.",
    );
  }
  const totalBytes = parts.reduce((sum, part) => sum + part.size, 0);
  if (
    payload.total_bytes !== undefined &&
    payload.total_bytes !== totalBytes
  ) {
    throw new Error("The set manifest's total_bytes is inconsistent.");
  }
  const recordCounts = parts.map((part) => part.record_count);
  if (
    payload.total_records !== undefined &&
    recordCounts.every((value) => value !== undefined)
  ) {
    const total = recordCounts.reduce((sum, value) => sum + (value ?? 0), 0);
    if (payload.total_records !== total) {
      throw new Error("The set manifest's total_records is inconsistent.");
    }
  }
  const mediaCounts = parts.map((part) => part.media_count);
  if (
    payload.total_media !== undefined &&
    mediaCounts.every((value) => value !== undefined)
  ) {
    const total = mediaCounts.reduce((sum, value) => sum + (value ?? 0), 0);
    if (payload.total_media !== total) {
      throw new Error("The set manifest's total_media is inconsistent.");
    }
  }
  return {
    format: "fsrs-cards-container-set",
    format_version: 1,
    container_name: payload.container_name.trim(),
    note_type:
      typeof payload.note_type === "string" ? payload.note_type : undefined,
    created_at:
      typeof payload.created_at === "string"
        ? payload.created_at
        : undefined,
    part_size: payload.part_size,
    part_count: parts.length,
    total_records:
      typeof payload.total_records === "number"
        ? payload.total_records
        : undefined,
    total_media:
      typeof payload.total_media === "number"
        ? payload.total_media
        : undefined,
    total_bytes:
      typeof payload.total_bytes === "number" ? payload.total_bytes : undefined,
    parts,
    set_sha256:
      typeof payload.set_sha256 === "string" ? payload.set_sha256 : undefined,
    generator:
      typeof payload.generator === "string" ? payload.generator : undefined,
  };
}

export async function detectFszcSelection(
  files: readonly File[],
): Promise<FszcSelection> {
  const manifests = files.filter((file) =>
    isFszcSetManifestName(file.name),
  );
  const containers = files.filter(
    (file) =>
      !isFszcSetManifestName(file.name) &&
      file.name.toLowerCase().endsWith(".fszc"),
  );
  const ignored = files.filter(
    (file) =>
      !isFszcSetManifestName(file.name) &&
      !file.name.toLowerCase().endsWith(".fszc"),
  );
  const ignoredWarnings =
    ignored.length === 0
      ? []
      : [`Ignored ${ignored.length} file(s) that are not .fszc containers.`];
  if (manifests.length === 0) {
    return {
      kind: "containers",
      files: containers,
      errors:
        containers.length === 0
          ? ["Choose at least one .fszc container."]
          : [],
      warnings: ignoredWarnings,
    };
  }
  const manifestFile = manifests[0];
  if (manifestFile === undefined) {
    return {
      kind: "containers",
      files: containers,
      errors: ["Choose at least one .fszc container."],
      warnings: [],
    };
  }
  if (manifests.length > 1) {
    return {
      kind: "set",
      manifest: null,
      manifestFile,
      parts: [],
      extras: containers,
      errors: ["Select only one .fszc-set.json manifest at a time."],
      warnings: [],
    };
  }
  if (manifestFile.size > MAX_SET_MANIFEST_BYTES) {
    return {
      kind: "set",
      manifest: null,
      manifestFile,
      parts: [],
      extras: containers,
      errors: ["The set manifest is larger than 1 MiB."],
      warnings: [],
    };
  }
  let manifest: FszcSetManifest;
  try {
    manifest = parseFszcSetManifest(
      await manifestFile.text(),
      manifestFile.size,
    );
  } catch (caught) {
    return {
      kind: "set",
      manifest: null,
      manifestFile,
      parts: [],
      extras: containers,
      errors: [
        caught instanceof Error
          ? caught.message
          : "The set manifest could not be read.",
      ],
      warnings: [],
    };
  }

  const byName = new Map<string, File>();
  const duplicates: string[] = [];
  for (const file of containers) {
    if (byName.has(file.name)) {
      duplicates.push(file.name);
    } else {
      byName.set(file.name, file);
    }
  }
  const errors: string[] = [];
  const warnings: string[] = [...ignoredWarnings];
  if (duplicates.length > 0) {
    errors.push(
      `The selection contains duplicate files: ${[...new Set(duplicates)].join(", ")}.`,
    );
  }
  const parts: File[] = [];
  const missing: string[] = [];
  for (const part of manifest.parts) {
    const file = byName.get(part.name);
    if (file === undefined) {
      missing.push(part.name);
      continue;
    }
    if (file.size !== part.size) {
      errors.push(
        `"${part.name}" is ${file.size.toLocaleString()} bytes, but the manifest expects ${part.size.toLocaleString()}.`,
      );
    }
    parts.push(file);
  }
  if (missing.length > 0) {
    errors.push(`Missing set part(s): ${missing.join(", ")}.`);
  }
  const expected = new Set(manifest.parts.map((part) => part.name));
  const extras = containers.filter((file) => !expected.has(file.name));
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

function emptyPreview(): FszcInspectOut {
  return {
    format: "fszc",
    format_version: 1,
    container_size: 0,
    record_count: 0,
    media_count: 0,
    media_bytes: 0,
    note_type_hint: "",
    note_type_name: "",
    note_type_fields: [],
    matched_note_type_key: null,
    qbank_id: "",
    year: "",
    deck_path: null,
    source: null,
    records_without_source: 0,
    field_names: [],
    note_types: [],
    warnings: [],
    errors: [],
    samples: [],
  };
}

export function aggregateInspects(
  entries: readonly FszcInspectEntry[],
): FszcAggregate {
  const successes: FszcInspectSuccess[] = [];
  const failures: FszcInspectFailure[] = [];
  const parts: FszcPartStatus[] = [];
  for (const entry of entries) {
    if ("preview" in entry) {
      successes.push(entry);
      parts.push({
        name: entry.file.name,
        size: entry.file.size,
        recordCount: entry.preview.record_count,
        mediaCount: entry.preview.media_count,
        mediaBytes: entry.preview.media_bytes,
        state: "ok",
      });
    } else {
      failures.push(entry);
      parts.push({
        name: entry.file.name,
        size: entry.file.size,
        recordCount: 0,
        mediaCount: 0,
        mediaBytes: 0,
        state: "error",
        error: entry.error,
      });
    }
  }
  const preview = emptyPreview();
  if (successes.length > 0) {
    const first = successes[0]?.preview ?? emptyPreview();
    preview.format_version = first.format_version;
    preview.note_type_hint = first.note_type_hint;
    preview.note_types = first.note_types ?? [];
    preview.samples = (first.samples ?? []).slice(0, 5);
  }
  const fieldNames = new Set<string>();
  const hints = new Set<string>();
  const sources = new Set<string>();
  for (const entry of successes) {
    preview.container_size += entry.preview.container_size;
    preview.record_count += entry.preview.record_count;
    preview.media_count += entry.preview.media_count;
    preview.media_bytes += entry.preview.media_bytes;
    preview.records_without_source =
      (preview.records_without_source ?? 0) +
      (entry.preview.records_without_source ?? 0);
    if (entry.preview.source) {
      sources.add(entry.preview.source);
    }
    for (const name of entry.preview.field_names) {
      fieldNames.add(name);
    }
    hints.add(entry.preview.note_type_hint);
    for (const warning of entry.preview.warnings ?? []) {
      preview.warnings?.push(`[${entry.file.name}] ${warning}`);
    }
    for (const issue of entry.preview.errors ?? []) {
      preview.errors?.push({
        ...issue,
        message: `[${entry.file.name}] ${issue.message}`,
      } satisfies FszcRecordIssue);
    }
  }
  preview.field_names = [...fieldNames].sort();
  preview.source = sources.size === 1 ? [...sources][0] ?? null : null;
  if (sources.size > 1) {
    preview.warnings?.push(
      "The set parts name different sources; choose one in the import options.",
    );
  }
  if (hints.size > 1) {
    preview.warnings?.push(
      "The set parts name different note-type hints; check the target type.",
    );
  }
  for (const failure of failures) {
    preview.warnings?.push(`[${failure.file.name}] ${failure.error}`);
  }
  return {
    preview,
    parts,
    errors: failures.map(
      (failure) => `[${failure.file.name}] ${failure.error}`,
    ),
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(1)} KB`;
  }
  if (bytes < 1_000_000_000) {
    return `${(bytes / 1_000_000).toFixed(1)} MB`;
  }
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

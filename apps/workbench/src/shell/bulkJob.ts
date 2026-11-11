/**
 * Bulk assistant jobs: a client-driven loop over a Browse selection.
 *
 * A job turns a large selection into a sequence of small proposal batches. The
 * cursor, instruction, and per-batch receipts live in this browser profile, so
 * a reload pauses the job and the learner can resume it later. Nothing is
 * applied by a job; every batch waits in the AI Inbox for approval.
 */

import { profileStorage } from "./profileStorage";

export const BULK_JOB_STORAGE = "fsrs-cards.assistant.bulk-job.v1";
export const BULK_BATCH_MIN = 5;
export const BULK_BATCH_MAX = 50;
export const BULK_BATCH_DEFAULT = 25;
export const BULK_SELECTION_MAX = 2_000;

export type BulkJobStatus =
  | "paused"
  | "running"
  | "cancelled"
  | "done"
  | "error";

export interface BulkJobBatch {
  batchId: string;
  count: number;
}

export interface BulkJobScope {
  noteIds: string[];
  query: string;
}

export interface BulkJob {
  id: string;
  instruction: string;
  scope: BulkJobScope;
  /** The resolved selection the job walks; each slice becomes one proposal. */
  noteIds: string[];
  batchSize: number;
  cursor: number;
  status: BulkJobStatus;
  batches: BulkJobBatch[];
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function createId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `job-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }
}

export function clampBulkBatchSize(value: number): number {
  if (!Number.isFinite(value)) {
    return BULK_BATCH_DEFAULT;
  }
  return Math.min(
    BULK_BATCH_MAX,
    Math.max(BULK_BATCH_MIN, Math.trunc(value)),
  );
}

/** Provider round trips needed for a selection at this batch size. */
export function estimateBulkBatches(
  total: number,
  batchSize: number,
): number {
  const size = clampBulkBatchSize(batchSize);
  return total <= 0 ? 0 : Math.ceil(total / size);
}

/** The next slice the job would send, or null when it is complete. */
export function nextBulkSlice(
  job: BulkJob,
): { start: number; ids: string[] } | null {
  if (job.cursor >= job.noteIds.length) {
    return null;
  }
  return {
    start: job.cursor,
    ids: job.noteIds.slice(
      job.cursor,
      job.cursor + clampBulkBatchSize(job.batchSize),
    ),
  };
}

export function createBulkJob(input: {
  scope: BulkJobScope;
  instruction: string;
  batchSize: number;
  noteIds: string[];
  now?: Date;
}): BulkJob {
  const stamp = (input.now ?? new Date()).toISOString();
  const noteIds = [...new Set(input.noteIds)].slice(0, BULK_SELECTION_MAX);
  return {
    id: createId(),
    instruction: input.instruction.trim().slice(0, 1_000),
    scope: {
      noteIds: [...new Set(input.scope.noteIds)].slice(
        0,
        BULK_SELECTION_MAX,
      ),
      query: input.scope.query.slice(0, 1_000),
    },
    noteIds,
    batchSize: clampBulkBatchSize(input.batchSize),
    cursor: 0,
    status: "paused",
    batches: [],
    error: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

const STATUSES: readonly BulkJobStatus[] = [
  "paused",
  "running",
  "cancelled",
  "done",
  "error",
];

/**
 * Accept only a well-formed stored job. A running job becomes paused: the loop
 * cannot survive a reload, and resuming must be explicit.
 */
export function normalizeBulkJob(value: unknown): BulkJob | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, instruction, cursor, batches, scope } = value;
  if (typeof id !== "string" || id === "") {
    return null;
  }
  if (typeof instruction !== "string" || instruction.trim() === "") {
    return null;
  }
  if (!Array.isArray(value.noteIds)) {
    return null;
  }
  const noteIds = value.noteIds
    .filter((item): item is string => typeof item === "string" && item !== "")
    .slice(0, BULK_SELECTION_MAX);
  if (noteIds.length === 0) {
    return null;
  }
  const status = STATUSES.includes(value.status as BulkJobStatus)
    ? (value.status as BulkJobStatus)
    : "paused";
  const safeCursor =
    typeof cursor === "number" && Number.isFinite(cursor)
      ? Math.min(noteIds.length, Math.max(0, Math.trunc(cursor)))
      : 0;
  const batchSize = clampBulkBatchSize(
    typeof value.batchSize === "number" ? value.batchSize : BULK_BATCH_DEFAULT,
  );
  const receipts: BulkJobBatch[] = Array.isArray(batches)
    ? batches
        .filter(
          (batch): batch is { batchId: string; count: number } =>
            isRecord(batch) &&
            typeof batch.batchId === "string" &&
            batch.batchId !== "",
        )
        .map((batch) => ({
          batchId: batch.batchId,
          count:
            typeof batch.count === "number" && Number.isFinite(batch.count)
              ? Math.max(0, Math.trunc(batch.count))
              : 0,
        }))
    : [];
  const scopeRecord = isRecord(scope) ? scope : {};
  const scopeIds = Array.isArray(scopeRecord.noteIds)
    ? scopeRecord.noteIds
        .filter((item): item is string => typeof item === "string")
        .slice(0, BULK_SELECTION_MAX)
    : [];
  const createdAt =
    typeof value.createdAt === "string"
      ? value.createdAt
      : new Date(0).toISOString();
  return {
    id,
    instruction: instruction.trim().slice(0, 1_000),
    scope: {
      noteIds: scopeIds,
      query:
        typeof scopeRecord.query === "string"
          ? scopeRecord.query.slice(0, 1_000)
          : "",
    },
    noteIds,
    batchSize,
    cursor: safeCursor,
    status: status === "running" ? "paused" : status,
    batches: receipts,
    error: typeof value.error === "string" ? value.error.slice(0, 500) : null,
    createdAt,
    updatedAt:
      typeof value.updatedAt === "string" ? value.updatedAt : createdAt,
  };
}

export function loadBulkJob(): BulkJob | null {
  try {
    const raw = profileStorage()?.getItem(BULK_JOB_STORAGE) ?? null;
    return raw === null ? null : normalizeBulkJob(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveBulkJob(job: BulkJob | null): void {
  try {
    if (job === null) {
      profileStorage()?.removeItem(BULK_JOB_STORAGE);
    } else {
      profileStorage()?.setItem(BULK_JOB_STORAGE, JSON.stringify(job));
    }
  } catch {
    // Browser storage can be unavailable; the job then lasts this session.
  }
}

export function bulkJobProgress(job: BulkJob): {
  done: number;
  total: number;
  percent: number;
} {
  const total = job.noteIds.length;
  const done = Math.min(total, Math.max(0, job.cursor));
  return {
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
  };
}

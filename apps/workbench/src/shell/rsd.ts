/**
 * RSD (retrieval at a specified date) scope shared by Browse and Transfer.
 *
 * RSD is a derived scope beside the search query, never part of the grammar.
 * The value is computed by the backend's FSRS engine; the workbench only
 * authors, normalizes, describes, and forwards the condition.
 */

export type RsdMode = "include" | "exclude";

export interface RsdCondition {
  /** Local study day, `YYYY-MM-DD`. */
  targetDate: string;
  /** Lower recall bound as a fraction in [0, 1], or null. */
  min: number | null;
  /** Upper recall bound as a fraction in [0, 1], or null. */
  max: number | null;
  mode: RsdMode;
}

/** The shape the export `SearchScope` stores. */
export interface RsdScopePayload {
  target_date: string;
  min: number | null;
  max: number | null;
  mode: RsdMode;
}

/** The shape the Browser cards/counts endpoints accept. */
export interface RsdClientPayload {
  date: string;
  min?: number;
  max?: number;
  mode?: RsdMode;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function fraction(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Normalize a stored condition; malformed or empty scopes become null. */
export function normalizeRsd(value: unknown): RsdCondition | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const targetDate =
    typeof record.targetDate === "string"
      ? record.targetDate
      : typeof record.target_date === "string"
        ? record.target_date
        : "";
  if (!isIsoDate(targetDate)) {
    return null;
  }
  const min = fraction(record.min);
  const max = fraction(record.max);
  if (min === null && max === null) {
    return null;
  }
  if (
    (min !== null && (min < 0 || min > 1)) ||
    (max !== null && (max < 0 || max > 1))
  ) {
    return null;
  }
  if (min !== null && max !== null && min > max) {
    return null;
  }
  return {
    targetDate,
    min,
    max,
    mode: record.mode === "exclude" ? "exclude" : "include",
  };
}

export function rsdEquals(
  left: RsdCondition | null,
  right: RsdCondition | null,
): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return (
    left.targetDate === right.targetDate &&
    left.min === right.min &&
    left.max === right.max &&
    left.mode === right.mode
  );
}

function percent(value: number): string {
  return `${Number((value * 100).toFixed(2))}%`;
}

/** A short human label, e.g. `RSD 2026-12-01: 40%–60%`. */
export function describeRsd(rsd: RsdCondition): string {
  const prefix = rsd.mode === "exclude" ? "Not RSD" : "RSD";
  const range =
    rsd.min !== null && rsd.max !== null
      ? rsd.min === rsd.max
        ? percent(rsd.min)
        : `${percent(rsd.min)}–${percent(rsd.max)}`
      : rsd.min !== null
        ? `≥ ${percent(rsd.min)}`
        : `≤ ${percent(rsd.max!)}`;
  return `${prefix} ${rsd.targetDate}: ${range}`;
}

function localIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * The default target: the active exam plan's date when one exists, otherwise
 * thirty days from today (both as local study days).
 */
export function defaultRsdDate(
  planTargetAt?: string | null,
  now: Date = new Date(),
): string {
  if (planTargetAt) {
    const parsed = new Date(planTargetAt);
    if (!Number.isNaN(parsed.getTime())) {
      return localIsoDate(parsed);
    }
  }
  const future = new Date(now.getTime());
  future.setDate(future.getDate() + 30);
  return localIsoDate(future);
}

export function rsdToScope(rsd: RsdCondition): RsdScopePayload {
  return {
    target_date: rsd.targetDate,
    min: rsd.min,
    max: rsd.max,
    mode: rsd.mode,
  };
}

export function rsdToClient(rsd: RsdCondition): RsdClientPayload {
  const payload: RsdClientPayload = { date: rsd.targetDate, mode: rsd.mode };
  if (rsd.min !== null) {
    payload.min = rsd.min;
  }
  if (rsd.max !== null) {
    payload.max = rsd.max;
  }
  return payload;
}

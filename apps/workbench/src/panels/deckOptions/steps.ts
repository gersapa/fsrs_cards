const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
};

export type StepField = "learning" | "relearning";

export type ParsedSteps =
  | { ok: true; steps: number[] }
  | { ok: false; error: string };

/** Render step seconds as the short `1m 10m 2h` form Anki-style fields use. */
export function formatSteps(steps: number[]): string {
  return steps
    .map((seconds) => {
      if (seconds % 86400 === 0) {
        return `${seconds / 86400}d`;
      }
      if (seconds % 3600 === 0) {
        return `${seconds / 3600}h`;
      }
      if (seconds % 60 === 0) {
        return `${seconds / 60}m`;
      }
      return `${seconds}s`;
    })
    .join(" ");
}

/**
 * Parse `1m 10m 2h` into seconds. Steps may be separated by whitespace,
 * commas, or semicolons so pasted Anki text (`10m, 2h`) is accepted.
 * A blank field means no steps; any unreadable token invalidates the whole
 * field instead of silently dropping it.
 */
export function parseSteps(value: string): number[] | null {
  const tokens = value.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length === 0) {
    return [];
  }
  const steps: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)([smhd])$/i.exec(token);
    if (!match) {
      return null;
    }
    const amount = Number(match[1]);
    const unit = (match[2] ?? "").toLowerCase();
    const seconds = Math.round(amount * (UNIT_SECONDS[unit] ?? 0));
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return null;
    }
    steps.push(seconds);
  }
  return steps;
}

export function parseStepField(field: StepField, value: string): ParsedSteps {
  const steps = parseSteps(value);
  if (steps !== null) {
    return { ok: true, steps };
  }
  const label = field === "learning" ? "Learning steps" : "Relearning steps";
  return {
    ok: false,
    error: `${label} must be durations such as 1m, 10m, 1h, or 1d, separated by spaces or commas.`,
  };
}

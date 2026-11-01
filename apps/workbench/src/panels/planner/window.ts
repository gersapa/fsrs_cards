export type WindowSelector = "start" | "days";

export const MAX_WINDOW_DAYS = 3660;

export function parseDays(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }
  const days = Number(trimmed);
  return Number.isInteger(days) && days >= 0 && days <= MAX_WINDOW_DAYS
    ? days
    : null;
}

export function blackoutMax(days: number | null): number | null {
  return days === null ? null : Math.max(0, days - 1);
}

export function validateBlackout(
  blackout: number,
  days: number | null,
): string | null {
  if (
    !Number.isInteger(blackout) ||
    blackout < 0 ||
    blackout > MAX_WINDOW_DAYS
  ) {
    return "Blackout days must be a whole number between 0 and 3660.";
  }
  if (days === null) {
    return "Set a start date or days available first.";
  }
  if (blackout !== 0 && blackout >= days) {
    return "Blackout days must be fewer than days available.";
  }
  return null;
}

export function buildWindowSelector(
  selector: WindowSelector,
  startDay: string,
  days: number | null,
): { start_day: string | null; available_days: number | null } {
  if (selector === "start" && startDay !== "") {
    return { start_day: startDay, available_days: null };
  }
  if (days !== null) {
    return { start_day: null, available_days: days };
  }
  if (startDay !== "") {
    return { start_day: startDay, available_days: null };
  }
  return { start_day: null, available_days: null };
}

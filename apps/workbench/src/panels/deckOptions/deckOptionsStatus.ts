import type {
  PresetOptimizationStatusOut,
  PresetOptionsOut,
} from "@fsrs-cards/api-client";

/** The minimum review count `fsrs_core` requires before optimizing. */
const MIN_OPTIMIZATION_REVIEWS = 400;

/** Human label for the selected preset's optimization state. */
export function optimizationStatusLabel(
  status: PresetOptimizationStatusOut | null | undefined,
): string {
  if (!status) {
    return "Not optimized yet";
  }
  if (status.state === "due") {
    return "Optimization is due";
  }
  if (status.state === "insufficient") {
    const missing = Math.max(
      0,
      MIN_OPTIMIZATION_REVIEWS - status.review_count,
    );
    return `Needs ${missing} more reviews`;
  }
  return "Optimized recently; waiting for more reviews";
}

/**
 * Why preset-option edits cannot be saved yet, or `null` when they can.
 *
 * The panel must not save the preset fields and then silently skip the
 * options PATCH; stale options from another preset must not be written either.
 */
export function presetOptionsSaveError(
  presetId: string,
  options: PresetOptionsOut | null,
): string | null {
  if (!options) {
    return "Preset options have not loaded yet. Nothing was saved; try again in a moment.";
  }
  if (options.preset_id !== presetId) {
    return "Preset options belong to another preset. Reopen Options and try again.";
  }
  return null;
}

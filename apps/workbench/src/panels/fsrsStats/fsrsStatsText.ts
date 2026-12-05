/**
 * Copy for the FSRS Stats window, adapted from the fsrs4anki-helper Steps
 * Stats report. Keeping it here lets the panel render the add-on's information
 * without shipping prose through the API.
 */

export const FIRST_RATING_LABELS = {
  again: "Again",
  hard: "Hard",
  good: "Good",
  "again-then-good": "Again Then Good",
  "good-then-again": "Good Then Again",
  lapse: "Lapse",
} as const;

export const FIRST_RATING_TONES = {
  again: "again",
  hard: "hard",
  good: "good",
  "again-then-good": "againThenGood",
  "good-then-again": "goodThenAgain",
  lapse: "lapse",
} as const;

export const MINIMUM_DATA_MESSAGE =
  "(data is insufficient, please keep current setting)";
export const KEEP_STEPS_BLANK_MESSAGE = "Keep the steps field blank.";
export const NO_RELEARNING_STEPS_MESSAGE = "You don't need relearning steps.";

export const STEP_STATS_WARNING =
  "Due to technical limitations, at most two learning steps and one relearning " +
  "step can be recommended. This doesn't mean you need that many steps, nor " +
  "that they are sufficient. If you are already using more steps and are using " +
  "FSRS, be cautious when changing the number of steps. Reducing steps may " +
  "significantly lower your retention, and FSRS takes a long time to adapt to " +
  "your new step configuration. This report scans review history and can take a " +
  "moment on large libraries.";

export const STEP_STATS_INTERPRETATION = [
  "This table shows the average time you wait before rating each card the next " +
    "time (Time Delay) based on your first rating of the day for each card in " +
    "the selected scope (Again, Hard, Good, or Lapse).",
  "It also shows how well you remember a card after each subsequent rating " +
    "(after its first rating) on average.",
  "The subsequent ratings after the first ratings of all cards in the scope " +
    "are gathered, sorted by ascending Time Delay (not shown in the table), and " +
    "then grouped into 4 groups (Time Delay 1 < 2 < 3 < 4).",
  "The 4 groups are further split and assigned to whatever the first rating of " +
    "the cards was (Again, Hard, Good, or Lapse). Each first rating therefore " +
    "has 4 groups of subsequent ratings (Groups 1, 2, 3, 4).",
  "Average retention rates (R̄1, R̄2, R̄3, R̄4) for each group of subsequent " +
    "ratings and the average overall retention (R̄) for the first ratings are " +
    "shown. Based on this, the average stability for cards after the first " +
    "rating of the day (Again, Hard, Good, or Lapse) is calculated.",
  "T_X% means that X% of the cards in the scope with a first rating (Again, " +
    "Hard, Good, or Lapse) are delayed by this amount of time or less until the " +
    "next rating.",
  "Recommended (re)learning steps are calculated from stability and desired " +
    "retention. The 1st learning step is based on S(Again). The 2nd learning " +
    "step is based on the minimum of {S(Hard) * 2 - S(Again), S(Good), " +
    "S(Again Then Good)}. The relearning step is based on S(Lapse).",
] as const;

export const TODAY_COLUMN_LABELS = {
  "past-day": "Past day",
  "past-week": "Past week",
  "past-month": "Past month",
} as const;

export const RETENTION_ROW_LABELS = {
  today: "Today",
  yesterday: "Yesterday",
  "last-week": "Last week",
  "last-year": "Last year",
} as const;

export const RETENTION_HELP =
  "True retention is the pass rate on cards in the Review state at least one " +
  "study day after their previous review. Learning, relearning, and " +
  "same-day reviews are excluded. It is a better indicator of learning " +
  "quality than the Again rate.";

export const RETENTION_MATURE_HELP =
  "Mature cards have an interval of 21 days or longer. Supermature cards have " +
  "an interval of 100 days or longer.";

export const FSRS_STATS_INTERPRETATION = [
  "Studied cards: the number of cards with FSRS memory states, excluding " +
    "suspended cards.",
  "Total review time: the time spent doing reviews. It does not include " +
    "suspended or deleted cards.",
  "Knowledge acquisition rate: cards memorized per hour of actively doing " +
    "reviews, calculated as the ratio of total knowledge and total time. Larger " +
    "values indicate efficient learning. If the collection is very young, this " +
    "number may initially be very low or very high.",
] as const;

export function scopeNote(
  scope: "preset" | "collection",
  presetName: string,
  basisPresetName: string,
): string {
  if (scope === "collection") {
    return (
      `Scope: whole collection. Collection scope uses the ${basisPresetName} ` +
      "preset's FSRS parameters and desired retention."
    );
  }
  return `Scope: all cards using preset ${presetName}.`;
}

export function collectionRecommendationNote(basisPresetName: string): string {
  return (
    "The Steps Stats recommendation pools every preset, so it applies to no " +
    `single preset. Adjust the ${basisPresetName} preset, or switch to a ` +
    "preset scope, before changing learning steps."
  );
}

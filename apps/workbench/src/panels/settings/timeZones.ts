/**
 * Common IANA time zones offered by the study calendar settings.
 *
 * The stored value is a full IANA identifier so `fsrs_core` can resolve DST
 * rules with `zoneinfo`. The list stays intentionally short: it covers the
 * zones most people study in, while `timeZoneGroups` always keeps a value that
 * was already saved in the profile selectable even when it is not listed here.
 */

export const DEFAULT_TIME_ZONE = "UTC";

export interface TimeZoneOption {
  value: string;
  label: string;
}

export interface TimeZoneOptionGroup {
  label: string;
  options: TimeZoneOption[];
}

const COMMON_TIME_ZONE_GROUPS: ReadonlyArray<TimeZoneOptionGroup> = [
  {
    label: "UTC",
    options: [{ value: "UTC", label: "UTC — Coordinated Universal Time" }],
  },
  {
    label: "Americas",
    options: [
      { value: "America/St_Johns", label: "St. John's — Newfoundland Time" },
      { value: "America/Halifax", label: "Halifax — Atlantic Time" },
      { value: "America/New_York", label: "New York — Eastern Time" },
      { value: "America/Toronto", label: "Toronto — Eastern Time" },
      { value: "America/Chicago", label: "Chicago — Central Time" },
      { value: "America/Mexico_City", label: "Mexico City — Central Time" },
      { value: "America/Denver", label: "Denver — Mountain Time" },
      { value: "America/Phoenix", label: "Phoenix — Mountain Time (no DST)" },
      { value: "America/Los_Angeles", label: "Los Angeles — Pacific Time" },
      { value: "America/Vancouver", label: "Vancouver — Pacific Time" },
      { value: "America/Anchorage", label: "Anchorage — Alaska Time" },
      { value: "Pacific/Honolulu", label: "Honolulu — Hawaii Time" },
      { value: "America/Sao_Paulo", label: "São Paulo — Brasília Time" },
      {
        value: "America/Argentina/Buenos_Aires",
        label: "Buenos Aires — Argentina Time",
      },
      { value: "America/Bogota", label: "Bogotá — Colombia Time" },
      { value: "America/Lima", label: "Lima — Peru Time" },
      { value: "America/Santiago", label: "Santiago — Chile Time" },
    ],
  },
  {
    label: "Europe",
    options: [
      { value: "Europe/London", label: "London — Greenwich Mean Time" },
      { value: "Europe/Dublin", label: "Dublin — Irish Standard Time" },
      { value: "Europe/Lisbon", label: "Lisbon — Western European Time" },
      { value: "Europe/Paris", label: "Paris — Central European Time" },
      { value: "Europe/Berlin", label: "Berlin — Central European Time" },
      { value: "Europe/Madrid", label: "Madrid — Central European Time" },
      { value: "Europe/Rome", label: "Rome — Central European Time" },
      { value: "Europe/Amsterdam", label: "Amsterdam — Central European Time" },
      { value: "Europe/Brussels", label: "Brussels — Central European Time" },
      { value: "Europe/Vienna", label: "Vienna — Central European Time" },
      { value: "Europe/Zurich", label: "Zurich — Central European Time" },
      { value: "Europe/Stockholm", label: "Stockholm — Central European Time" },
      { value: "Europe/Oslo", label: "Oslo — Central European Time" },
      { value: "Europe/Copenhagen", label: "Copenhagen — Central European Time" },
      { value: "Europe/Helsinki", label: "Helsinki — Eastern European Time" },
      { value: "Europe/Warsaw", label: "Warsaw — Central European Time" },
      { value: "Europe/Prague", label: "Prague — Central European Time" },
      { value: "Europe/Athens", label: "Athens — Eastern European Time" },
      { value: "Europe/Istanbul", label: "Istanbul — Türkiye Time" },
      { value: "Europe/Moscow", label: "Moscow — Moscow Standard Time" },
    ],
  },
  {
    label: "Africa and the Middle East",
    options: [
      { value: "Africa/Lagos", label: "Lagos — West Africa Time" },
      { value: "Africa/Cairo", label: "Cairo — Eastern European Time" },
      { value: "Africa/Nairobi", label: "Nairobi — East Africa Time" },
      { value: "Africa/Johannesburg", label: "Johannesburg — South Africa Time" },
      { value: "Asia/Jerusalem", label: "Jerusalem — Israel Time" },
      { value: "Asia/Riyadh", label: "Riyadh — Arabia Standard Time" },
      { value: "Asia/Dubai", label: "Dubai — Gulf Standard Time" },
      { value: "Asia/Tehran", label: "Tehran — Iran Standard Time" },
    ],
  },
  {
    label: "Asia",
    options: [
      { value: "Asia/Karachi", label: "Karachi — Pakistan Standard Time" },
      { value: "Asia/Kolkata", label: "Kolkata — India Standard Time" },
      { value: "Asia/Kathmandu", label: "Kathmandu — Nepal Time" },
      { value: "Asia/Dhaka", label: "Dhaka — Bangladesh Standard Time" },
      { value: "Asia/Bangkok", label: "Bangkok — Indochina Time" },
      { value: "Asia/Jakarta", label: "Jakarta — Western Indonesia Time" },
      { value: "Asia/Shanghai", label: "Shanghai — China Standard Time" },
      { value: "Asia/Hong_Kong", label: "Hong Kong — Hong Kong Time" },
      { value: "Asia/Taipei", label: "Taipei — Taipei Time" },
      { value: "Asia/Singapore", label: "Singapore — Singapore Time" },
      { value: "Asia/Manila", label: "Manila — Philippine Time" },
      { value: "Asia/Seoul", label: "Seoul — Korea Standard Time" },
      { value: "Asia/Tokyo", label: "Tokyo — Japan Standard Time" },
    ],
  },
  {
    label: "Oceania",
    options: [
      { value: "Australia/Perth", label: "Perth — Australian Western Time" },
      { value: "Australia/Brisbane", label: "Brisbane — Australian Eastern Time (no DST)" },
      { value: "Australia/Adelaide", label: "Adelaide — Australian Central Time" },
      { value: "Australia/Sydney", label: "Sydney — Australian Eastern Time" },
      { value: "Australia/Melbourne", label: "Melbourne — Australian Eastern Time" },
      { value: "Pacific/Auckland", label: "Auckland — New Zealand Time" },
    ],
  },
];

/**
 * Groups for the timezone select. A saved zone that is not in the common list
 * is shown first so switching profiles never silently rewrites an existing
 * choice to UTC.
 */
export function timeZoneGroups(saved: string): TimeZoneOptionGroup[] {
  const current = saved.trim() === "" ? DEFAULT_TIME_ZONE : saved.trim();
  const groups = COMMON_TIME_ZONE_GROUPS.map((group) => ({
    label: group.label,
    options: group.options.map((option) => ({ ...option })),
  }));
  const known = groups.some((group) =>
    group.options.some((option) => option.value === current),
  );
  if (!known) {
    groups.unshift({
      label: "Saved in this profile",
      options: [{ value: current, label: `${current} (saved)` }],
    });
  }
  return groups;
}

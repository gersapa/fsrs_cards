import type { FsrsCardsClient } from "@fsrs-cards/api-client";

const SEEDED_SETTINGS_VERSION = 1;
const UTC = "UTC";

/** The IANA zone reported by the desktop webview (or browser) for this device. */
export function detectDeviceTimeZone(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) {
      return null;
    }
    // Throws for an identifier the runtime cannot format; that keeps an
    // unusable value out of the persisted settings.
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/**
 * Adopt the device time zone for a profile that has never saved settings.
 *
 * The backend seeds a new profile with `user_settings.version = 1` and
 * `timezone = "UTC"`. A profile whose settings were changed has a higher
 * version, so an explicit choice (including UTC) is never overwritten.
 *
 * Best effort: callers decide whether a failure should block startup.
 */
export async function adoptDetectedTimeZone(
  client: FsrsCardsClient,
  detect: () => string | null = detectDeviceTimeZone,
): Promise<void> {
  const settings = await client.getSettings();
  if (
    settings.version !== SEEDED_SETTINGS_VERSION ||
    settings.timezone !== UTC
  ) {
    return;
  }
  const zone = detect();
  if (!zone || zone === settings.timezone) {
    return;
  }
  await client.updateSettings({ version: settings.version, timezone: zone });
}

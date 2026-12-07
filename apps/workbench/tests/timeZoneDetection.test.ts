import type { FsrsCardsClient } from "@fsrs-cards/api-client";
import { describe, expect, it, vi } from "vitest";

import { adoptDetectedTimeZone } from "../src/app/timeZoneDetection";

function clientWith(
  settings: { version: number; timezone: string },
  updateSettings = vi.fn(async () => ({})),
): FsrsCardsClient {
  return {
    getSettings: vi.fn(async () => settings),
    updateSettings,
  } as unknown as FsrsCardsClient;
}

describe("device time zone adoption", () => {
  it("adopts the device zone for a newly seeded profile", async () => {
    const updateSettings = vi.fn(async () => ({}));
    const client = clientWith(
      { version: 1, timezone: "UTC" },
      updateSettings,
    );

    await adoptDetectedTimeZone(client, () => "Europe/Berlin");

    expect(updateSettings).toHaveBeenCalledWith({
      version: 1,
      timezone: "Europe/Berlin",
    });
  });

  it("never overwrites a saved time zone", async () => {
    const updateSettings = vi.fn(async () => ({}));
    const client = clientWith(
      { version: 2, timezone: "UTC" },
      updateSettings,
    );

    await adoptDetectedTimeZone(client, () => "Europe/Berlin");

    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("leaves an imported non-UTC zone alone", async () => {
    const updateSettings = vi.fn(async () => ({}));
    const client = clientWith(
      { version: 1, timezone: "Asia/Tokyo" },
      updateSettings,
    );

    await adoptDetectedTimeZone(client, () => "Europe/Berlin");

    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("does nothing when the device zone is unavailable", async () => {
    const updateSettings = vi.fn(async () => ({}));
    const client = clientWith(
      { version: 1, timezone: "UTC" },
      updateSettings,
    );

    await adoptDetectedTimeZone(client, () => null);

    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("does nothing when the device reports UTC", async () => {
    const updateSettings = vi.fn(async () => ({}));
    const client = clientWith(
      { version: 1, timezone: "UTC" },
      updateSettings,
    );

    await adoptDetectedTimeZone(client, () => "UTC");

    expect(updateSettings).not.toHaveBeenCalled();
  });
});

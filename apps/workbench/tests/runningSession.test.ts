import {
  FsrsCardsApiError,
  type FsrsCardsClient,
  type SessionStateOut,
  type SessionSummaryOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it, vi } from "vitest";

import { WorkbenchEventBus } from "../src/shell/events";
import { pauseRunningSet } from "../src/shell/runningSession";

function summary(
  overrides: Partial<SessionSummaryOut> = {},
): SessionSummaryOut {
  return {
    allow_ahead: false,
    coverage: {},
    created_at: "2026-11-10T00:00:00Z",
    ended_at: null,
    ended_reason: null,
    mode: "filtered",
    queue_as_of: "2026-11-10T00:00:00Z",
    scope: { query: "tag:biology" },
    seed: 1,
    session_id: "00000000-0000-0000-0000-000000000001",
    settings: {},
    status: "active",
    target_count: null,
    updated_at: "2026-11-10T00:00:00Z",
    ...overrides,
  };
}

function state(status = "paused"): SessionStateOut {
  return {
    counts: { planned: 10, remaining: 4, reviewed: 6, skipped: 0 },
    items: [],
    next_item_id: null,
    session: summary({ status }),
  };
}

function clientWith(overrides: Partial<FsrsCardsClient>): FsrsCardsClient {
  return overrides as FsrsCardsClient;
}

describe("pauseRunningSet", () => {
  it("does nothing when no set is running", async () => {
    const client = clientWith({
      getActiveSession: vi.fn().mockResolvedValue(null),
    });
    const events = new WorkbenchEventBus();
    const paused = vi.fn();
    const hint = vi.fn();
    events.on("session.paused", paused);
    events.on("status.hint", hint);

    await expect(pauseRunningSet(client, events)).resolves.toBeNull();
    expect(paused).not.toHaveBeenCalled();
    expect(hint).not.toHaveBeenCalled();
  });

  it("pauses the running set and reports it to the workbench", async () => {
    const pauseSession = vi.fn().mockResolvedValue(state());
    const client = clientWith({
      getActiveSession: vi.fn().mockResolvedValue(state("active")),
      pauseSession,
    });
    const events = new WorkbenchEventBus();
    const paused = vi.fn();
    events.on("session.paused", paused);

    await expect(pauseRunningSet(client, events)).resolves.toEqual(state());
    expect(pauseSession).toHaveBeenCalledWith(
      "00000000-0000-0000-0000-000000000001",
    );
    expect(paused).toHaveBeenCalledWith({
      sessionId: "00000000-0000-0000-0000-000000000001",
    });
  });

  it("treats a set that ended before the pause as gone", async () => {
    const client = clientWith({
      getActiveSession: vi.fn().mockResolvedValue(state("active")),
      pauseSession: vi
        .fn()
        .mockRejectedValue(
          new FsrsCardsApiError(
            409,
            "session_not_active",
            "Session is not active (status: ended)",
          ),
        ),
    });
    const events = new WorkbenchEventBus();
    const paused = vi.fn();
    events.on("session.paused", paused);

    await expect(pauseRunningSet(client, events)).resolves.toBeNull();
    expect(paused).not.toHaveBeenCalled();
  });
});

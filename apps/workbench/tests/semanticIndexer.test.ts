import type {
  RetrievalIndexNotesOut,
  RetrievalIndexOut,
  RetrievalStatusOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkbenchEventBus } from "../src/shell/events";
import {
  SemanticIndexController,
  storageLease,
  type ActivitySource,
  type SemanticIndexClient,
} from "../src/shell/semanticIndexer";

const MODEL_KEY = "fsrs-cards.semantic-index.model.v1";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

class FakeActivity implements ActivitySource {
  visible = true;
  private activity = new Set<() => void>();
  private visibility = new Set<(visible: boolean) => void>();

  subscribe(handler: () => void): () => void {
    this.activity.add(handler);
    return () => this.activity.delete(handler);
  }

  isVisible(): boolean {
    return this.visible;
  }

  subscribeVisibility(handler: (visible: boolean) => void): () => void {
    this.visibility.add(handler);
    return () => this.visibility.delete(handler);
  }

  emit(): void {
    for (const handler of this.activity) {
      handler();
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const handler of this.visibility) {
      handler(visible);
    }
  }
}

function status(
  patch: Partial<RetrievalStatusOut> = {},
): RetrievalStatusOut {
  return {
    available: true,
    model_id: "model",
    dimension: 3,
    indexed: 0,
    total: 5,
    stale: 5,
    coverage: 0,
    ...patch,
  };
}

function makeClient(
  patch: Partial<SemanticIndexClient> = {},
): SemanticIndexClient {
  return {
    getRetrievalStatus: vi.fn(async () => status()),
    getActiveSession: vi.fn(async () => null),
    indexRetrievalBatch: vi.fn(
      async (): Promise<RetrievalIndexOut> => ({
        processed: 5,
        indexed: 5,
        total: 5,
        remaining: 0,
        model_id: "model",
      }),
    ),
    indexRetrievalNotes: vi.fn(
      async (noteIds: string[]): Promise<RetrievalIndexNotesOut> => ({
        processed: noteIds.length,
        skipped: 0,
        model_id: "model",
      }),
    ),
    rebuildRetrievalIndex: vi.fn(async () => status()),
    ...patch,
  };
}

function makeController(
  client: SemanticIndexClient,
  options: {
    storage?: Storage;
    activity?: FakeActivity;
    autoEnabled?: boolean;
  } = {},
) {
  const activity = options.activity ?? new FakeActivity();
  const controller = new SemanticIndexController({
    client,
    events: new WorkbenchEventBus(),
    storage: options.storage ?? memoryStorage(),
    getAutoEnabled: () => options.autoEnabled ?? true,
    activity,
    timing: {
      autoGapMs: 10,
      writeThroughDebounceMs: 100,
      statusPollMs: 9_999_999,
      sessionPollMs: 9_999_999,
    },
  });
  return { controller, activity };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("SemanticIndexController", () => {
  it("starts an automatic pass only after 60 s idle", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const client = makeClient();
    const { controller } = makeController(client);
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(client.indexRetrievalBatch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(client.indexRetrievalBatch).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("restarts the idle wait when activity arrives", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const client = makeClient();
    const { controller, activity } = makeController(client);
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(30_000);
    activity.emit();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(client.indexRetrievalBatch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(30_000);
    expect(client.indexRetrievalBatch).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("blocks while a session is active and re-arms after it ends", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const active = {
      session: { status: "active", session_id: "s1" },
    } as unknown as SessionStateOut;
    const client = makeClient({
      getActiveSession: vi.fn(async () => active),
    });
    const bus = new WorkbenchEventBus();
    const controller = new SemanticIndexController({
      client,
      events: bus,
      storage: memoryStorage(),
      getAutoEnabled: () => true,
      activity: new FakeActivity(),
      timing: {
        statusPollMs: 9_999_999,
        sessionPollMs: 9_999_999,
      },
    });
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(61_000);
    expect(client.indexRetrievalBatch).not.toHaveBeenCalled();

    bus.emit("session.ended", { sessionId: "s1", status: "ended" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(client.indexRetrievalBatch).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("debounces note.saved into index-notes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const client = makeClient();
    const bus = new WorkbenchEventBus();
    const controller = new SemanticIndexController({
      client,
      events: bus,
      storage: memoryStorage(),
      getAutoEnabled: () => true,
      activity: new FakeActivity(),
      timing: {
        writeThroughDebounceMs: 100,
        statusPollMs: 9_999_999,
        sessionPollMs: 9_999_999,
      },
    });
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    bus.emit("note.saved", { noteId: "n1" });
    await vi.advanceTimersByTimeAsync(99);
    expect(client.indexRetrievalNotes).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(client.indexRetrievalNotes).toHaveBeenCalledWith(["n1"]);
    controller.dispose();
  });

  it("requires an explicit build when the model changed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const storage = memoryStorage();
    storage.setItem(MODEL_KEY, "old-model");
    const client = makeClient({
      getRetrievalStatus: vi.fn(async () =>
        status({ model_id: "new-model" }),
      ),
    });
    const { controller } = makeController(client, { storage });
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.getSnapshot().phase).toBe("pendingBuild");
    await vi.advanceTimersByTimeAsync(61_000);
    expect(client.indexRetrievalBatch).not.toHaveBeenCalled();
    controller.dispose();
  });

  it("stops a manual run at its note budget", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    let indexed = 0;
    const client = makeClient({
      getRetrievalStatus: vi.fn(async () =>
        status({ total: 100, indexed: 0, stale: 100 }),
      ),
      indexRetrievalBatch: vi.fn(async () => {
        indexed += 1;
        return {
          processed: 1,
          indexed,
          total: 100,
          remaining: 100 - indexed,
          model_id: "model",
        };
      }),
    });
    const controller = new SemanticIndexController({
      client,
      events: new WorkbenchEventBus(),
      storage: memoryStorage(),
      getAutoEnabled: () => true,
      activity: new FakeActivity(),
      timing: {
        manualWindowNotes: 2,
        manualWindowMs: 9_999_999,
        autoGapMs: 0,
        statusPollMs: 9_999_999,
        sessionPollMs: 9_999_999,
      },
    });
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    await controller.startManual();
    const snapshot = controller.getSnapshot();
    expect(snapshot.phase).toBe("paused");
    expect(snapshot.pauseReason).toBe("budget");
    expect(client.indexRetrievalBatch).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it("does not run automatic work when the setting is off", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const client = makeClient();
    const { controller } = makeController(client, { autoEnabled: false });
    controller.start();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(client.indexRetrievalBatch).not.toHaveBeenCalled();
    controller.dispose();
  });
});

describe("storageLease", () => {
  it("admits one owner and allows takeover after the TTL", () => {
    const lease = storageLease(memoryStorage(), "lease", 1_000);
    expect(lease.acquire("a", 0)).toBe(true);
    expect(lease.acquire("b", 0)).toBe(false);
    expect(lease.isHolder("a", 500)).toBe(true);
    expect(lease.acquire("b", 1_001)).toBe(true);
    expect(lease.isHolder("a", 1_001)).toBe(false);
    lease.release("b");
    expect(lease.acquire("a", 1_001)).toBe(true);
  });
});

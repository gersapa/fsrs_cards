/**
 * Client-driven semantic index maintenance.
 *
 * React-free so the idle, session, budget, lease, and write-through rules can
 * be unit-tested in the Node Vitest environment. The controller only talks to
 * the existing retrieval endpoints; it never writes notes.
 */

import type {
  RetrievalIndexNotesOut,
  RetrievalIndexOut,
  RetrievalStatusOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";

import type { WorkbenchEventBus } from "./events";
import {
  ACTIVITY_TICK_MS,
  AUTO_BATCH,
  AUTO_GAP_MS,
  AUTO_WINDOW_MS,
  AUTO_WINDOW_NOTES,
  ERROR_BACKOFF_MS,
  IDLE_MS,
  LEASE_TTL_MS,
  MANUAL_BATCH,
  MANUAL_WINDOW_MS,
  MANUAL_WINDOW_NOTES,
  SESSION_POLL_MS,
  STATUS_POLL_MS,
  WAKE_REFRESH_MS,
  WRITE_THROUGH_CAP,
  WRITE_THROUGH_DEBOUNCE_MS,
  WRITE_THROUGH_FLUSH,
  buildReason,
  chipFor,
  decideAutoAction,
  estimateBuildMinutes,
  shouldQueueWriteThrough,
  type BuildReason,
  type ChipModel,
  type PauseReason,
  type SemanticIndexCounts,
  type SemanticIndexMode,
  type SemanticIndexState,
} from "./semanticIndexPolicy";

const LEASE_KEY = "fsrs-cards.semantic-index.lease.v1";
const MODEL_KEY = "fsrs-cards.semantic-index.model.v1";
const ACTIVITY_KEY = "fsrs-cards.semantic-index.activity.v1";
const ACTIVITY_WRITE_MS = 5_000;

export interface SemanticIndexClient {
  getRetrievalStatus(): Promise<RetrievalStatusOut>;
  getActiveSession(): Promise<SessionStateOut | null>;
  indexRetrievalBatch(limit?: number): Promise<RetrievalIndexOut>;
  indexRetrievalNotes(noteIds: string[]): Promise<RetrievalIndexNotesOut>;
  rebuildRetrievalIndex(): Promise<RetrievalStatusOut>;
}

export interface Scheduler {
  now(): number;
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(handler: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface ActivitySource {
  subscribe(onActivity: () => void): () => void;
  isVisible(): boolean;
  subscribeVisibility(onChange: (visible: boolean) => void): () => void;
}

export interface LeaseStore {
  acquire(ownerId: string, now: number): boolean;
  heartbeat(ownerId: string, now: number): boolean;
  release(ownerId: string): void;
  isHolder(ownerId: string, now: number): boolean;
}

export interface SemanticIndexControllerOptions {
  client: SemanticIndexClient;
  events: WorkbenchEventBus;
  storage: Storage | null;
  getAutoEnabled: () => boolean;
  subscribeAutoEnabled?: (listener: () => void) => () => void;
  scheduler?: Scheduler;
  activity?: ActivitySource;
  lease?: LeaseStore;
  ownerId?: string;
  pauseWhenHidden?: boolean;
  /** Test seam; the default is the production timing table. */
  timing?: Partial<SemanticIndexTiming>;
}

export interface SemanticIndexTiming {
  idleMs: number;
  activityTickMs: number;
  autoWindowMs: number;
  autoWindowNotes: number;
  autoGapMs: number;
  manualWindowMs: number;
  manualWindowNotes: number;
  writeThroughDebounceMs: number;
  statusPollMs: number;
  sessionPollMs: number;
  leaseTtlMs: number;
  wakeRefreshMs: number;
  errorBackoffMs: number;
}

const TIMING: SemanticIndexTiming = {
  idleMs: IDLE_MS,
  activityTickMs: ACTIVITY_TICK_MS,
  autoWindowMs: AUTO_WINDOW_MS,
  autoWindowNotes: AUTO_WINDOW_NOTES,
  autoGapMs: AUTO_GAP_MS,
  manualWindowMs: MANUAL_WINDOW_MS,
  manualWindowNotes: MANUAL_WINDOW_NOTES,
  writeThroughDebounceMs: WRITE_THROUGH_DEBOUNCE_MS,
  statusPollMs: STATUS_POLL_MS,
  sessionPollMs: SESSION_POLL_MS,
  leaseTtlMs: LEASE_TTL_MS,
  wakeRefreshMs: WAKE_REFRESH_MS,
  errorBackoffMs: ERROR_BACKOFF_MS,
};

export interface SemanticIndexSnapshot extends SemanticIndexState {
  autoEnabled: boolean;
  buildReason: BuildReason;
  estimateMinutes: number;
  chip: ChipModel | null;
}

const DEFAULT_COUNTS: SemanticIndexCounts = {
  available: false,
  modelId: null,
  indexed: 0,
  total: 0,
  stale: 0,
};

const defaultScheduler: Scheduler = {
  now: () => Date.now(),
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (handler, ms) => globalThis.setInterval(handler, ms),
  clearInterval: (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

export function browserActivitySource(): ActivitySource {
  const target = globalThis as typeof globalThis & {
    window?: Window;
    document?: Document;
  };
  const windowRef = target.window;
  const documentRef = target.document;
  if (!windowRef || !documentRef) {
    return {
      subscribe: () => () => undefined,
      isVisible: () => true,
      subscribeVisibility: () => () => undefined,
    };
  }
  const names = [
    "pointerdown",
    "pointermove",
    "keydown",
    "wheel",
    "touchstart",
    "focus",
  ] as const;
  return {
    subscribe(onActivity) {
      for (const name of names) {
        windowRef.addEventListener(name, onActivity, { passive: true });
      }
      return () => {
        for (const name of names) {
          windowRef.removeEventListener(name, onActivity);
        }
      };
    },
    isVisible: () => documentRef.visibilityState !== "hidden",
    subscribeVisibility(onChange) {
      const handler = () =>
        onChange(documentRef.visibilityState !== "hidden");
      documentRef.addEventListener("visibilitychange", handler);
      return () =>
        documentRef.removeEventListener("visibilitychange", handler);
    },
  };
}

export function storageLease(
  storage: Storage | null,
  key: string = LEASE_KEY,
  ttlMs: number = LEASE_TTL_MS,
): LeaseStore {
  function read(now: number): { owner: string; expiresAt: number } | null {
    try {
      const raw = storage?.getItem(key);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as {
        owner?: unknown;
        expiresAt?: unknown;
      };
      if (
        typeof parsed.owner !== "string" ||
        typeof parsed.expiresAt !== "number"
      ) {
        return null;
      }
      return parsed.expiresAt > now
        ? { owner: parsed.owner, expiresAt: parsed.expiresAt }
        : null;
    } catch {
      return null;
    }
  }

  function write(owner: string, now: number): void {
    try {
      storage?.setItem(
        key,
        JSON.stringify({ owner, expiresAt: now + ttlMs }),
      );
    } catch {
      // Storage unavailable: behave as the single writer.
    }
  }

  return {
    acquire(owner, now) {
      const current = read(now);
      if (current && current.owner !== owner) {
        return false;
      }
      write(owner, now);
      return true;
    },
    heartbeat(owner, now) {
      const current = read(now);
      if (current && current.owner !== owner) {
        return false;
      }
      write(owner, now);
      return true;
    },
    release(owner) {
      try {
        const raw = storage?.getItem(key);
        if (!raw) {
          return;
        }
        const parsed = JSON.parse(raw) as { owner?: unknown };
        if (parsed.owner === owner) {
          storage?.removeItem(key);
        }
      } catch {
        // Best effort.
      }
    },
    isHolder(owner, now) {
      const current = read(now);
      return current === null || current.owner === owner;
    },
  };
}

function randomOwner(): string {
  const cryptoObject = globalThis as typeof globalThis & {
    crypto?: Crypto;
  };
  if (cryptoObject.crypto?.randomUUID) {
    return cryptoObject.crypto.randomUUID();
  }
  return `owner-${Math.random().toString(36).slice(2)}`;
}

export class SemanticIndexController {
  private readonly client: SemanticIndexClient;
  private readonly events: WorkbenchEventBus;
  private readonly storage: Storage | null;
  private readonly getAutoEnabled: () => boolean;
  private readonly subscribeAutoEnabled?: (listener: () => void) => () => void;
  private readonly scheduler: Scheduler;
  private readonly activity: ActivitySource;
  private readonly lease: LeaseStore;
  private readonly ownerId: string;
  private readonly pauseWhenHidden: boolean;
  private readonly timing: SemanticIndexTiming;

  private readonly listeners = new Set<() => void>();
  private state: SemanticIndexSnapshot;
  private lastActivityAt = 0;
  private lastActivityWrite = 0;
  private sessionActive = false;
  private lastIndexedModelId: string | null;
  private budgetExhausted = false;
  private resumeMode: SemanticIndexMode = null;
  private running = false;
  private stopRequested = false;
  private stopReason: PauseReason = null;
  private disposed = false;
  private refreshing = false;
  private refreshQueued = false;
  private tickHandle: unknown = null;
  private disconnect: Array<() => void> = [];
  private debounceHandle: unknown = null;
  private refreshHandle: unknown = null;
  private writePending = new Set<string>();
  private upToDateHandle: unknown = null;
  private lastStatusAt = 0;
  private lastSessionAt = 0;

  constructor(options: SemanticIndexControllerOptions) {
    this.client = options.client;
    this.events = options.events;
    this.storage = options.storage;
    this.getAutoEnabled = options.getAutoEnabled;
    this.subscribeAutoEnabled = options.subscribeAutoEnabled;
    this.scheduler = options.scheduler ?? defaultScheduler;
    this.activity = options.activity ?? browserActivitySource();
    this.ownerId = options.ownerId ?? randomOwner();
    this.pauseWhenHidden = options.pauseWhenHidden ?? false;
    this.timing = { ...TIMING, ...options.timing };
    this.lease =
      options.lease ??
      storageLease(this.storage, LEASE_KEY, this.timing.leaseTtlMs);
    this.lastIndexedModelId = this.readStorage(MODEL_KEY);
    this.state = {
      phase: "unavailable",
      mode: null,
      pauseReason: null,
      counts: DEFAULT_COUNTS,
      processedThisRun: 0,
      runStartedAt: null,
      error: null,
      dialogOpen: false,
      autoEnabled: this.getAutoEnabled(),
      buildReason: null,
      estimateMinutes: 0,
      chip: null,
    };
  }

  // -- external interface ------------------------------------------------

  getSnapshot = (): SemanticIndexSnapshot => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(): void {
    if (this.disposed || this.tickHandle !== null) {
      return;
    }
    this.lastActivityAt = this.scheduler.now();
    this.disconnect = [
      this.events.on("note.saved", ({ noteId }) => this.onNoteSaved(noteId)),
      this.events.on("note.deleted", ({ noteId }) => this.onNoteDeleted(noteId)),
      this.events.on("cards.changed", () => this.scheduleRefresh()),
      this.events.on("library.changed", () => this.scheduleRefresh()),
      this.events.on("recycleBin.changed", () => this.scheduleRefresh()),
      this.events.on("settings.changed", () => this.scheduleRefresh()),
      this.events.on("session.started", () => this.onSessionStarted()),
      this.events.on("session.paused", () => this.onSessionStopped()),
      this.events.on("session.ended", () => this.onSessionStopped()),
      this.events.on("session.deleted", () => this.onSessionStopped()),
      this.activity.subscribe(() => this.onActivity()),
      this.activity.subscribeVisibility((visible) => this.onVisibility(visible)),
    ];
    if (this.subscribeAutoEnabled) {
      this.disconnect.push(
        this.subscribeAutoEnabled(() => {
          this.publish({ autoEnabled: this.getAutoEnabled() });
          if (!this.getAutoEnabled() && this.state.mode === "auto") {
            this.requestStop("user");
          }
        }),
      );
    }
    this.lastActivityAt = this.scheduler.now();
    this.lastStatusAt = 0;
    this.lastSessionAt = 0;
    this.tickHandle = this.scheduler.setInterval(
      () => this.tick(),
      this.timing.activityTickMs,
    );
    void this.bootstrap();
  }

  stop(): void {
    // Stop an in-flight run loop after its current batch; otherwise unmounting
    // or switching accounts would keep calling the index endpoint.
    this.stopRequested = true;
    this.stopReason = "user";
    if (this.tickHandle !== null) {
      this.scheduler.clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    if (this.debounceHandle !== null) {
      this.scheduler.clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }
    if (this.refreshHandle !== null) {
      this.scheduler.clearTimeout(this.refreshHandle);
      this.refreshHandle = null;
    }
    if (this.upToDateHandle !== null) {
      this.scheduler.clearTimeout(this.upToDateHandle);
      this.upToDateHandle = null;
    }
    for (const disconnect of this.disconnect) {
      disconnect();
    }
    this.disconnect = [];
    this.writePending.clear();
    this.releaseLease();
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.listeners.clear();
  }

  async refreshStatus(): Promise<void> {
    if (this.disposed) {
      return;
    }
    if (this.refreshing) {
      this.refreshQueued = true;
      return;
    }
    this.refreshing = true;
    try {
      const status = await this.client.getRetrievalStatus();
      if (this.disposed) {
        return;
      }
      this.lastStatusAt = this.scheduler.now();
      this.applyStatus(status);
    } catch {
      if (!this.disposed && !this.running) {
        this.publish({ phase: "error", error: "Could not read the semantic index." });
      }
    } finally {
      this.refreshing = false;
      if (this.refreshQueued && !this.disposed) {
        this.refreshQueued = false;
        void this.refreshStatus();
      }
    }
  }

  async startManual(): Promise<void> {
    if (this.disposed || this.running) {
      return;
    }
    if (!this.state.counts.available) {
      return;
    }
    this.budgetExhausted = false;
    this.resumeMode = null;
    await this.run("manual");
  }

  stopRun(): void {
    this.resumeMode = null;
    if (this.running) {
      this.requestStop("user");
    } else {
      this.publish({
        phase: "paused",
        pauseReason: "user",
        mode: null,
        error: null,
      });
    }
  }

  openDialog(): void {
    void this.refreshStatus();
    this.publish({ dialogOpen: true });
  }

  closeDialog(): void {
    this.publish({ dialogOpen: false });
  }

  async rebuild(): Promise<void> {
    if (this.running) {
      return;
    }
    try {
      await this.client.rebuildRetrievalIndex();
      await this.refreshStatus();
      await this.startManual();
    } catch {
      this.publish({
        phase: "error",
        error: "Could not rebuild the semantic index.",
      });
    }
  }

  // -- lifecycle ---------------------------------------------------------

  private async bootstrap(): Promise<void> {
    await this.refreshStatus();
    await this.refreshSession();
    this.tick();
  }

  private tick(): void {
    if (this.disposed) {
      return;
    }
    const now = this.scheduler.now();
    if (now - this.lastStatusAt >= this.timing.statusPollMs) {
      void this.refreshStatus();
    }
    if (now - this.lastSessionAt >= this.timing.sessionPollMs) {
      this.lastSessionAt = now;
      void this.refreshSession();
    }
    if (this.running) {
      return;
    }
    if (this.writePending.size > 0) {
      void this.flushWriteThrough();
    }
    if (this.pauseWhenHidden && !this.activity.isVisible()) {
      return;
    }
    if (this.state.phase === "error") {
      return;
    }
    if (
      this.state.phase === "paused" &&
      (this.state.pauseReason === "user" || this.state.pauseReason === "busy")
    ) {
      return;
    }
    const decision = decideAutoAction({
      now,
      lastActivityAt: this.lastActivityAt,
      sharedActivityAt: this.readSharedActivity(),
      idleMs: this.timing.idleMs,
      autoEnabled: this.getAutoEnabled(),
      available: this.state.counts.available,
      sessionActive: this.sessionActive,
      stale: this.state.counts.stale,
      buildReason: this.buildReason(),
      running: false,
      budgetExhausted: this.budgetExhausted,
    });
    if (decision === "start") {
      void this.run("auto");
      return;
    }
    if (
      this.state.phase === "pendingBuild" &&
      decision !== "pending-build" &&
      this.state.pauseReason === null
    ) {
      this.publish({ phase: "idle" });
    } else if (
      decision === "pending-build" &&
      this.state.phase !== "pendingBuild" &&
      this.state.phase !== "paused"
    ) {
      this.publish({
        phase: "pendingBuild",
        buildReason: this.buildReason(),
      });
    }
  }

  private onActivity(): void {
    const now = this.scheduler.now();
    this.lastActivityAt = now;
    this.budgetExhausted = false;
    if (now - this.lastActivityWrite >= ACTIVITY_WRITE_MS) {
      this.lastActivityWrite = now;
      this.writeStorage(ACTIVITY_KEY, String(now));
    }
    if (this.running && this.state.mode === "auto") {
      this.requestStop("activity");
    }
  }

  private onVisibility(visible: boolean): void {
    if (!visible) {
      if (this.pauseWhenHidden && this.running) {
        this.requestStop("hidden");
      }
      return;
    }
    this.lastActivityAt = this.scheduler.now();
    void this.refreshStatus();
  }

  private onNoteSaved(noteId: string): void {
    this.onActivity();
    if (
      !this.getAutoEnabled() ||
      !shouldQueueWriteThrough(this.state.counts.available, this.sessionActive)
    ) {
      return;
    }
    if (!this.writePending.has(noteId)) {
      this.writePending.add(noteId);
      if (this.writePending.size > WRITE_THROUGH_CAP) {
        this.writePending.clear();
        return;
      }
    }
    if (this.debounceHandle !== null) {
      this.scheduler.clearTimeout(this.debounceHandle);
    }
    this.debounceHandle = this.scheduler.setTimeout(() => {
      this.debounceHandle = null;
      void this.flushWriteThrough();
    }, this.timing.writeThroughDebounceMs);
  }

  private onNoteDeleted(noteId: string): void {
    this.writePending.delete(noteId);
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    if (this.refreshHandle !== null) {
      return;
    }
    this.refreshHandle = this.scheduler.setTimeout(() => {
      this.refreshHandle = null;
      void this.refreshStatus();
    }, this.timing.wakeRefreshMs);
  }

  private async refreshSession(): Promise<void> {
    this.lastSessionAt = this.scheduler.now();
    try {
      const active = await this.client.getActiveSession();
      this.sessionActive = active?.session.status === "active";
    } catch {
      // Keep the last known state; events and the next poll reconcile it.
    }
  }

  private onSessionStarted(): void {
    this.sessionActive = true;
    if (this.running) {
      this.requestStop("session");
    }
  }

  private onSessionStopped(): void {
    this.sessionActive = false;
    const resume = this.resumeMode;
    if (resume === null) {
      return;
    }
    this.resumeMode = null;
    if (resume === "manual") {
      void this.startManual();
    } else {
      this.tick();
    }
  }

  // -- run loop ----------------------------------------------------------

  private async run(mode: "auto" | "manual"): Promise<void> {
    if (this.running || this.disposed) {
      return;
    }
    const now = this.scheduler.now();
    if (!this.lease.acquire(this.ownerId, now)) {
      this.publish({ phase: "blocked" });
      return;
    }
    if (mode === "manual") {
      await this.refreshSession();
      if (this.sessionActive) {
        this.releaseLease();
        this.resumeMode = "manual";
        this.publish({ phase: "paused", pauseReason: "session", mode: null });
        return;
      }
    }
    this.running = true;
    this.stopRequested = false;
    this.stopReason = null;
    this.budgetExhausted = false;
    this.resumeMode = null;
    this.publish({
      phase: "running",
      mode,
      pauseReason: null,
      processedThisRun: 0,
      runStartedAt: now,
      error: null,
    });
    try {
      await this.runLoop(mode, now);
    } finally {
      this.running = false;
      this.releaseLease();
    }
  }

  private async runLoop(mode: "auto" | "manual", startedAt: number): Promise<void> {
    while (!this.disposed) {
      if (this.stopRequested) {
        this.paused(this.stopReason ?? "user");
        return;
      }
      if (this.sessionActive) {
        this.resumeMode = mode;
        this.paused("session");
        return;
      }
      if (this.buildReason() !== null && mode === "auto") {
        this.paused(null);
        this.publish({ phase: "pendingBuild" });
        return;
      }
      const now = this.scheduler.now();
      if (mode === "auto") {
        const lastActivity = Math.max(
          this.lastActivityAt,
          this.readSharedActivity(),
        );
        if (now - lastActivity < this.timing.idleMs) {
          this.paused("activity");
          return;
        }
        if (this.sessionActive) {
          this.resumeMode = mode;
          this.paused("session");
          return;
        }
      }
      const budgetMs = mode === "auto" ? this.timing.autoWindowMs : this.timing.manualWindowMs;
      const budgetNotes =
        mode === "auto" ? this.timing.autoWindowNotes : this.timing.manualWindowNotes;
      if (
        now - startedAt >= budgetMs ||
        this.state.processedThisRun >= budgetNotes
      ) {
        this.budgetExhausted = true;
        this.paused("budget");
        return;
      }
      if (!this.lease.heartbeat(this.ownerId, now)) {
        this.paused("busy");
        return;
      }
      const before = this.state.counts.stale;
      let result: RetrievalIndexOut;
      try {
        result = await this.client.indexRetrievalBatch(
          mode === "auto" ? AUTO_BATCH : MANUAL_BATCH,
        );
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status === 409) {
          if (await this.retryBusy()) {
            continue;
          }
          this.paused("busy");
          return;
        }
        if (status === 503) {
          this.publish({
            phase: "unavailable",
            mode: null,
            pauseReason: null,
            error: null,
          });
          return;
        }
        this.error(
          error instanceof Error
            ? error.message
            : "Could not update the semantic index.",
        );
        return;
      }
      if (this.disposed) {
        return;
      }
      const counts: SemanticIndexCounts = {
        available: true,
        modelId: result.model_id,
        indexed: result.indexed,
        total: result.total,
        stale: Math.max(0, result.total - result.indexed),
      };
      const processed = this.state.processedThisRun + result.processed;
      this.publish({
        counts,
        processedThisRun: processed,
        buildReason: buildReason(counts, this.lastIndexedModelId),
        estimateMinutes: estimateBuildMinutes(counts.stale),
        chip: chipFor(this.state, this.getAutoEnabled()),
      });
      if (result.remaining === 0) {
        this.finish();
        return;
      }
      if (result.processed === 0 || result.remaining >= before) {
        this.error("The semantic index stopped making progress.");
        return;
      }
      if (mode === "auto") {
        await this.wait(this.timing.autoGapMs);
      }
    }
  }

  private async retryBusy(): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await this.wait(2_000);
      if (this.disposed) {
        return false;
      }
      if (this.lease.isHolder(this.ownerId, this.scheduler.now())) {
        return true;
      }
    }
    return false;
  }

  private async flushWriteThrough(): Promise<void> {
    if (
      this.disposed ||
      this.running ||
      this.sessionActive ||
      !this.state.counts.available ||
      this.writePending.size === 0
    ) {
      return;
    }
    if (!this.lease.acquire(this.ownerId, this.scheduler.now())) {
      this.scheduler.setTimeout(() => {
        void this.flushWriteThrough();
      }, 5_000);
      return;
    }
    const ids = Array.from(this.writePending).slice(0, WRITE_THROUGH_FLUSH);
    for (const id of ids) {
      this.writePending.delete(id);
    }
    try {
      const result = await this.client.indexRetrievalNotes(ids);
      if (this.disposed) {
        return;
      }
      if (result.processed > 0) {
        const counts = {
          ...this.state.counts,
          indexed: Math.min(
            this.state.counts.total,
            this.state.counts.indexed + result.processed,
          ),
        };
        counts.stale = Math.max(0, counts.total - counts.indexed);
        this.publishCounts(counts);
      }
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 409) {
        for (const id of ids) {
          this.writePending.add(id);
        }
        this.scheduler.setTimeout(() => {
          void this.flushWriteThrough();
        }, 2_000);
      } else if (status !== 503) {
        this.publish({ error: "Could not index the saved note." });
      }
    } finally {
      this.releaseLease();
    }
  }

  private async wait(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      this.scheduler.setTimeout(resolve, ms);
    });
  }

  private requestStop(reason: PauseReason): void {
    this.stopRequested = true;
    this.stopReason = reason;
  }

  private paused(reason: PauseReason): void {
    if (reason === "budget") {
      this.budgetExhausted = true;
    }
    if (reason === "session") {
      this.resumeMode = this.state.mode;
    }
    this.publish({
      phase: "paused",
      mode: null,
      pauseReason: reason,
    });
  }

  private finish(): void {
    const counts = {
      ...this.state.counts,
      indexed: this.state.counts.total,
      stale: 0,
    };
    if (counts.modelId !== null) {
      this.lastIndexedModelId = counts.modelId;
      this.writeStorage(MODEL_KEY, counts.modelId);
    }
    this.publish({
      phase: "idle",
      mode: null,
      pauseReason: null,
      counts,
      buildReason: null,
      estimateMinutes: 0,
      chip: { label: "Semantic index up to date", tone: "normal" },
      error: null,
    });
    if (this.upToDateHandle !== null) {
      this.scheduler.clearTimeout(this.upToDateHandle);
    }
    this.upToDateHandle = this.scheduler.setTimeout(() => {
      this.upToDateHandle = null;
      this.publish({});
    }, 5_000);
  }

  private error(message: string): void {
    this.publish({
      phase: "error",
      mode: null,
      error: message,
    });
    this.scheduler.setTimeout(() => {
      if (!this.disposed && this.state.phase === "error") {
        void this.refreshStatus();
      }
    }, this.timing.errorBackoffMs);
  }

  // -- state helpers -----------------------------------------------------

  private applyStatus(status: RetrievalStatusOut): void {
    const counts: SemanticIndexCounts = {
      available: status.available,
      modelId: status.model_id,
      indexed: status.indexed,
      total: status.total,
      stale: status.stale,
    };
    if (this.running) {
      // Batch responses are authoritative during a run; an older status
      // response must not roll the counters back.
      return;
    }
    const reason = buildReason(counts, this.lastIndexedModelId);
    if (
      counts.available &&
      counts.stale === 0 &&
      counts.modelId !== null
    ) {
      this.lastIndexedModelId = counts.modelId;
      this.writeStorage(MODEL_KEY, counts.modelId);
    }
    if (
      this.state.phase === "paused" &&
      (this.state.pauseReason === "user" ||
        this.state.pauseReason === "session" ||
        this.state.pauseReason === "budget")
    ) {
      this.publishCounts(counts);
      return;
    }
    const phase = !counts.available
      ? "unavailable"
      : reason !== null
        ? "pendingBuild"
        : "idle";
    this.publish({
      phase,
      counts,
      buildReason: reason,
      estimateMinutes: estimateBuildMinutes(counts.stale),
      error: null,
    });
  }

  private publishCounts(counts: SemanticIndexCounts): void {
    this.publish({
      counts,
      buildReason: buildReason(counts, this.lastIndexedModelId),
      estimateMinutes: estimateBuildMinutes(counts.stale),
    });
  }

  private buildReason(): BuildReason {
    return buildReason(this.state.counts, this.lastIndexedModelId);
  }

  private publish(patch: Partial<SemanticIndexSnapshot>): void {
    const next: SemanticIndexSnapshot = {
      ...this.state,
      ...patch,
      autoEnabled: this.getAutoEnabled(),
    };
    if (patch.counts === undefined) {
      next.counts = this.state.counts;
    }
    next.chip = patch.chip !== undefined ? patch.chip : chipFor(next, next.autoEnabled);
    this.state = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private releaseLease(): void {
    this.lease.release(this.ownerId);
  }

  private readSharedActivity(): number {
    const raw = this.readStorage(ACTIVITY_KEY);
    const value = raw === null ? 0 : Number(raw);
    return Number.isFinite(value) ? value : 0;
  }

  private readStorage(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      this.storage?.setItem(key, value);
    } catch {
      // Storage unavailable: per-tab behavior only.
    }
  }
}

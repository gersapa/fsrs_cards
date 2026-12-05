import type { FszcProgress } from "@fsrs-cards/api-client";

export type ProgressPhase =
  | "uploading"
  | "reading"
  | "media"
  | "notes"
  | "done"
  | "cancelled"
  | "failed";

export type ProgressTone = "active" | "success" | "warning" | "danger";

export interface TransferLocalStage {
  id: string;
  label: string;
  unit: string;
  completed: number;
  total: number | null;
  ticker?: string | null;
}

export interface FszcProgressState {
  /** Zero-based index of the part currently importing. */
  partIndex: number;
  partCount: number;
  /** Records from parts that already finished (or failed). */
  baseProcessed: number;
  overallTotal: number;
  snapshot: FszcProgress | null;
  cancelling: boolean;
  failure: string | null;
  startedAt?: number | null;
  endedAt?: number | null;
  samples?: readonly ProgressSample[];
  lastActivityAt?: number | null;
  lastKey?: string | null;
  summary?: { records?: number; media?: number; parts?: number } | null;
  localStage?: TransferLocalStage | null;
}

export interface ProgressView {
  title: string;
  count: string;
  percent: number | null;
  ticker: string | null;
  tone: ProgressTone;
  indeterminate: boolean;
}

export interface ProgressSample {
  at: number;
  processed: number;
  stage?: string;
}

export interface Throughput {
  perSecond: number;
  remainingSeconds: number | null;
}

const COUNT_FORMAT = new Intl.NumberFormat("en-US");

export function formatCount(value: number): string {
  return COUNT_FORMAT.format(Math.max(0, Math.round(value)));
}

export function progressPercent(processed: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((processed / total) * 100)));
}

export function overallProcessed(state: FszcProgressState): number {
  const current = state.snapshot?.processed ?? 0;
  const processed = Math.max(0, state.baseProcessed + current);
  if (state.overallTotal <= 0) {
    return processed;
  }
  return Math.min(Math.max(0, state.overallTotal), processed);
}

export function buildProgressView(
  state: FszcProgressState,
  kind: "import" | "export" = "import",
): ProgressView {
  const noun = kind === "export" ? "Export" : "Import";
  const snapshot = state.snapshot;
  const total = Math.max(0, state.overallTotal);
  const processed = overallProcessed(state);
  const hasTotal = total > 0;

  if (state.failure) {
    return {
      title: `${noun} failed`,
      count: countLabel(processed, total, "records"),
      percent: hasTotal ? progressPercent(processed, total) : null,
      ticker: state.failure,
      tone: "danger",
      indeterminate: false,
    };
  }

  const phase: ProgressPhase =
    snapshot === null
      ? "uploading"
      : (snapshot.phase as ProgressPhase);

  if (phase === "uploading" || phase === "reading") {
    return {
      title:
        kind === "export"
          ? "Preparing archive…"
          : phase === "uploading"
            ? "Uploading container…"
            : "Reading container…",
      count: countLabel(processed, total, "records"),
      percent: null,
      ticker: null,
      tone: "active",
      indeterminate: true,
    };
  }

  if (phase === "media") {
    const mediaTotal = snapshot?.total ?? 0;
    const mediaProcessed = snapshot?.processed ?? 0;
    return {
      title: "Preparing media",
      count: countLabel(mediaProcessed, mediaTotal, "media"),
      percent:
        mediaTotal > 0
          ? progressPercent(mediaProcessed, mediaTotal)
          : null,
      ticker: snapshot?.current ?? null,
      tone: "active",
      indeterminate: mediaTotal <= 0,
    };
  }

  if (phase === "done") {
    return {
      title: `${noun} complete`,
      count: countLabel(total, total, "records"),
      percent: 100,
      ticker: null,
      tone: "success",
      indeterminate: false,
    };
  }

  if (phase === "cancelled") {
    return {
      title: state.cancelling ? "Cancelling…" : `${noun} cancelled`,
      count: countLabel(processed, total, "records"),
      percent: hasTotal ? progressPercent(processed, total) : null,
      ticker: null,
      tone: "warning",
      indeterminate: false,
    };
  }

  if (phase === "failed") {
    return {
      title: `${noun} failed`,
      count: countLabel(processed, total, "records"),
      percent: hasTotal ? progressPercent(processed, total) : null,
      ticker: snapshot?.message ?? null,
      tone: "danger",
      indeterminate: false,
    };
  }

  return {
    title: state.cancelling
      ? "Cancelling…"
      : kind === "export"
        ? "Writing archive"
        : "Importing records",
    count: countLabel(processed, total, "records"),
    percent: hasTotal ? progressPercent(processed, total) : null,
    ticker: snapshot?.current ?? null,
    tone: "active",
    indeterminate: !hasTotal,
  };
}

function countLabel(
  processed: number,
  total: number,
  noun: string,
): string {
  const current = formatCount(processed);
  if (total <= 0) {
    return `${current} ${noun}`;
  }
  return `${current} / ${formatCount(total)} ${noun}`;
}

export function throughput(
  samples: readonly ProgressSample[],
  now: number,
  total: number,
  processed: number,
): Throughput | null {
  const window = samples.filter((sample) => now - sample.at <= 6_000);
  if (window.length < 2) {
    return null;
  }
  const first = window[0];
  const last = window[window.length - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  const elapsed = (last.at - first.at) / 1_000;
  if (elapsed < 2) {
    return null;
  }
  const rate = (last.processed - first.processed) / elapsed;
  if (!Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return {
    perSecond: rate,
    remainingSeconds:
      total > processed ? Math.round((total - processed) / rate) : 0,
  };
}

export function formatEta(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) {
    return `~${whole}s`;
  }
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (minutes < 60) {
    return rest === 0 ? `~${minutes}m` : `~${minutes}m ${rest}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes === 0
    ? `~${hours}h`
    : `~${hours}h ${remainingMinutes}m`;
}

export function importProgressId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  cryptoApi?.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Poll the backend while an import request is pending. A 404 is expected until
 * the server has received the body and registered the id, so it never stops
 * the watch; the request itself decides when the import is over.
 */
export function startProgressPolling(
  fetchSnapshot: (progressId: string) => Promise<FszcProgress>,
  progressId: string,
  onUpdate: (snapshot: FszcProgress) => void,
  intervalMs = 250,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;

  const stop = () => {
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const tick = async () => {
    if (stopped || inFlight) {
      return;
    }
    inFlight = true;
    try {
      const snapshot = await fetchSnapshot(progressId);
      if (stopped) {
        return;
      }
      onUpdate(snapshot);
      if (
        snapshot.done ||
        snapshot.phase === "failed" ||
        snapshot.phase === "cancelled"
      ) {
        stop();
        return;
      }
    } catch {
      // Not registered yet (upload), expired, or another worker: keep waiting.
    } finally {
      inFlight = false;
    }
    if (!stopped) {
      timer = setTimeout(() => void tick(), intervalMs);
    }
  };

  void tick();
  return stop;
}

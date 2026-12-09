import { useEffect, useRef, useState } from "react";

import type {
  FsrsCardsClient,
  PresetReschedulePreviewOut,
  PresetRescheduleProgressOut,
  PresetRescheduleReportOut,
} from "@fsrs-cards/api-client";

import { DialogFrame } from "../../shell/DialogFrame";
import {
  formatCount,
  progressFraction,
  type StageProgressView,
} from "../../shell/progress/stageProgress";
import { StageProgress } from "../../shell/progress/StagedProgress";
import styles from "./PresetRescheduleDialog.module.css";
import {
  initialSnapshot,
  reportDetail,
  reportStatusLabel,
  rescheduleProgressId,
  skipBreakdown,
} from "./presetReschedule";

export interface PresetRescheduleTarget {
  presetId: string;
  name: string;
  preview: PresetReschedulePreviewOut;
}

type Phase = "confirm" | "running" | "finished";

export function PresetRescheduleDialog({
  targets,
  client,
  container,
  onClose,
  onFinished,
}: {
  targets: PresetRescheduleTarget[];
  client: FsrsCardsClient;
  container?: Element | null;
  onClose(): void;
  onFinished(): void;
}) {
  const [phase, setPhase] = useState<Phase>("confirm");
  const [index, setIndex] = useState(0);
  const [snapshot, setSnapshot] = useState<PresetRescheduleProgressOut | null>(
    null,
  );
  const [reports, setReports] = useState<PresetRescheduleReportOut[]>([]);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stoppedRef = useRef(false);
  const currentRef = useRef<{ presetId: string; progressId: string } | null>(
    null,
  );

  const target = targets[Math.min(index, targets.length - 1)];
  const totalCards = targets.reduce(
    (sum, item) => sum + item.preview.counts.review_scope,
    0,
  );

  useEffect(() => {
    if (phase !== "running") {
      return;
    }
    let active = true;
    const run = async () => {
      const collected: PresetRescheduleReportOut[] = [];
      for (let position = 0; position < targets.length; position += 1) {
        if (!active || stoppedRef.current) {
          break;
        }
        const current = targets[position];
        if (current === undefined) {
          break;
        }
        setIndex(position);
        setCancelling(false);
        const progressId = rescheduleProgressId();
        currentRef.current = { presetId: current.presetId, progressId };
        setSnapshot(initialSnapshot(current.preview));
        let polling = true;
        const poll = (async () => {
          while (active && polling) {
            try {
              const next = await client.getPresetRescheduleProgress(
                current.presetId,
                progressId,
              );
              if (active) {
                setSnapshot(next);
              }
              if (next.done) {
                return;
              }
            } catch {
              // Not registered yet; the start request is authoritative.
            }
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
        })();
        try {
          const report = await client.presetReschedule(current.presetId, {
            progress_id: progressId,
            expected_preset_version: current.preview.preset_version,
          });
          if (!active) {
            return;
          }
          collected.push(report);
          setReports([...collected]);
        } catch (caught) {
          if (active) {
            setError(
              caught instanceof Error ? caught.message : "Reschedule failed.",
            );
          }
          break;
        } finally {
          polling = false;
          await poll;
          currentRef.current = null;
        }
      }
      if (active) {
        setPhase("finished");
        onFinished();
      }
    };
    void run();
    return () => {
      active = false;
    };
    // The run starts once and owns its loop; targets and client are fixed for
    // the life of the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function requestCancel() {
    const current = currentRef.current;
    setCancelling(true);
    stoppedRef.current = true;
    if (current === null) {
      return;
    }
    try {
      await client.cancelPresetReschedule(
        current.presetId,
        current.progressId,
      );
    } catch {
      // The run finished first; the report already says so.
    }
  }

  const stage = (() => {
    if (target === undefined) {
      return null;
    }
    const progress = snapshot ?? initialSnapshot(target.preview);
    const total = progress.total;
    const label =
      targets.length > 1
        ? `Preset ${index + 1} of ${targets.length}: ${target.name}`
        : target.name;
    return {
      id: "preset-reschedule",
      label,
      detail:
        progress.skipped > 0
          ? `${formatCount(progress.skipped)} skipped`
          : null,
      unit: "cards",
      completed: progress.processed,
      total: total > 0 ? total : null,
      fraction: progressFraction(progress.processed, total),
      tone: "active" as const,
      countText:
        total > 0
          ? `${formatCount(progress.processed)} / ${formatCount(total)} cards`
          : `${formatCount(progress.processed)} cards`,
      ticker: progress.message,
      rateText: null,
      etaText: null,
      stalled: false,
      stalledText: null,
    };
  })();

  const finished = phase === "finished";
  const failed = error !== null || reports.some((item) => item.status === "failed");
  const stopped =
    !failed &&
    reports.some(
      (item) => item.status === "cancelled" || item.status === "stopped",
    );
  const view: StageProgressView = {
    overall: null,
    stage: finished ? null : (stage as StageProgressView["stage"]),
    completion:
      phase === "finished"
        ? {
            tone: failed ? "danger" : stopped ? "warning" : "success",
            title: failed
              ? "Reschedule did not finish"
              : stopped
                ? "Reschedule stopped"
                : "Reschedule complete",
            detail: error ?? "",
          }
        : null,
    liveMessage: "",
  };

  return (
    <DialogFrame
      title="Reschedule cards on change"
      subject="reschedule"
      hint="Replays each review card's history and updates its due date. No review entries are written."
      helpTopic="decks"
      testId="preset-reschedule-dialog"
      onClose={onClose}
    >
      <div className={styles.body}>
        {phase === "confirm" ? (
          <>
            <p className={styles.lead}>
              {targets.length === 1
                ? `Replay the review history of ${formatCount(totalCards)} review card(s) in ${targets[0]?.name ?? "this preset"} and update their due dates?`
                : `Replay the review history of ${formatCount(totalCards)} review card(s) across ${targets.length} presets and update their due dates?`}
            </p>
            <ul className={styles.list}>
              {targets.map((item) => (
                <li key={item.presetId}>
                  <strong>{item.name}</strong> —{" "}
                  {formatCount(item.preview.counts.review_scope)} review cards
                  {skipBreakdown(item.preview)}
                </li>
              ))}
            </ul>
            <p className={styles.note}>
              Only review-state cards are replayed. New and learning cards are
              left alone, and suspended or buried review cards are skipped. This
              changes due dates only; it does not create review entries.
              {targets.length > 1
                ? " The presets run one after another."
                : ""}
            </p>
            {error ? <p className={styles.error}>{error}</p> : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={() => setPhase("running")}
              >
                Reschedule
              </button>
            </div>
          </>
        ) : null}

        {phase === "running" ? (
          <StageProgress
            view={view}
            cancel={{
              label: "Cancel",
              pendingLabel: "Cancelling…",
              pending: cancelling,
              onCancel: () => void requestCancel(),
            }}
            testId="preset-reschedule-progress"
          />
        ) : null}

        {finished ? (
          <>
            <StageProgress view={view} testId="preset-reschedule-progress" />
            <ul className={styles.list}>
              {reports.map((report) => {
                const name =
                  targets.find((item) => item.presetId === report.preset_id)
                    ?.name ?? "Preset";
                return (
                  <li key={report.preset_id}>
                    <strong>{name}</strong> — {reportStatusLabel(report)}:{" "}
                    {reportDetail(report)}
                  </li>
                );
              })}
              {reports.length < targets.length ? (
                <li>
                  {targets.length - reports.length} preset(s) were not started.
                </li>
              ) : null}
            </ul>
            {error ? <p className={styles.error}>{error}</p> : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                onClick={onClose}
                autoFocus
              >
                Close
              </button>
            </div>
          </>
        ) : null}
      </div>
    </DialogFrame>
  );
}

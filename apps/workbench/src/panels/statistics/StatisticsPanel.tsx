import type { StatsSummaryOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./StatisticsPanel.module.css";

function percent(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

export function StatisticsPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [summary, setSummary] = useState<StatsSummaryOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setSummary(await client.getStatsSummary());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load statistics.");
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
    const offReview = events.on("review.submitted", () => {
      void load();
    });
    const offUndo = events.on("review.undone", () => {
      void load();
    });
    const offEnded = events.on("session.ended", () => {
      void load();
    });
    return () => {
      offReview();
      offUndo();
      offEnded();
    };
  }, [events, load]);

  return (
    <section className={styles.panel} data-testid="statistics-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <div>
          <h1>Statistics</h1>
          <p>
            {summary
              ? `${summary.retention.from_day} → ${summary.retention.to_day}`
              : "Retention, workload, and review-kind breakdown."}
          </p>
        </div>
        <div className={styles.headerActions}>
          <button className={styles.ghost} type="button" onClick={() => void load()}>
            Refresh
          </button>
          <HelpButton
            topic="statistics"
            subject="Statistics"
            hint="Retention, workload, recent days, and interval distribution for the whole library."
          />
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <p className={styles.muted}>Loading…</p> : null}

      {summary ? (
        <>
          <div className={styles.tiles}>
            <div className={styles.tile}>
              <span className={styles.label}>Retention</span>
              <span className={styles.value}>{percent(summary.retention.retention)}</span>
              <span className={styles.hint}>
                {summary.retention.again + summary.retention.hard + summary.retention.good + summary.retention.easy}{" "}
                reviews
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.label}>Again rate</span>
              <span className={styles.value}>
                {percent(
                  summary.retention.total
                    ? summary.retention.again / summary.retention.total
                    : null,
                )}
              </span>
              <span className={styles.hint}>{summary.retention.again} lapses</span>
            </div>
            <div className={styles.tile}>
              <span className={styles.label}>Lapse rate</span>
              <span className={styles.value}>{percent(summary.lapses.lapse_rate)}</span>
              <span className={styles.hint}>
                {summary.lapses.lapses} / {summary.lapses.reviews}
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.label}>Reviews logged</span>
              <span className={styles.value}>{summary.lapses.reviews}</span>
              <span className={styles.hint}>
                {Object.entries(summary.kind_breakdown)
                  .map(([kind, count]) => `${kind}: ${count}`)
                  .join(" · ") || "no session items"}
              </span>
            </div>
          </div>

          <div className={styles.grid}>
            <section>
              <h2>Next 7 days</h2>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Study day</th>
                    <th>Due</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.workload.forecast.slice(0, 7).map((day) => (
                    <tr key={day.study_day}>
                      <td>{day.study_day}</td>
                      <td>{day.due_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section>
              <h2>Recent days</h2>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Study day</th>
                    <th>Reviews</th>
                    <th>Minutes</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.workload.days
                    .slice()
                    .reverse()
                    .slice(0, 10)
                    .map((day) => (
                      <tr key={day.study_day}>
                        <td>{day.study_day}</td>
                        <td>{day.reviews}</td>
                        <td>{Math.round(day.duration_ms / 60000)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          </div>

          <section className={styles.intervals}>
            <h2>Interval distribution</h2>
            <ul>
              {summary.intervals.bins.map((bin) => (
                <li key={`${bin.low}-${bin.high}`}>
                  <span>
                    {bin.low}–{bin.high === 2147483647 ? "∞" : bin.high} days
                  </span>
                  <span>{bin.count}</span>
                </li>
              ))}
              {summary.intervals.bins.length === 0 ? <li>No intervals recorded yet.</li> : null}
            </ul>
          </section>
        </>
      ) : null}
    </section>
  );
}

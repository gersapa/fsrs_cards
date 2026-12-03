import type { PresetOut, StepsStatsOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import { useServices } from "../../shell/PanelServicesContext";
import { loadSchedulingTools } from "../../shell/schedulingToolsPreferences";
import type { PanelProps } from "../../shell/types";
import {
  formatCardsPerHour,
  formatDelaySeconds,
  formatHours,
  formatLearningSteps,
  formatPercent,
  formatRelearningStep,
} from "./fsrsStatsFormat";
import {
  loadFsrsStatsPreferences,
  saveFsrsStatsPreferences,
  type FsrsStatsRange,
  type FsrsStatsScope,
} from "./fsrsStatsPreferences";
import {
  FIRST_RATING_LABELS,
  FIRST_RATING_TONES,
  FSRS_STATS_INTERPRETATION,
  RETENTION_HELP,
  RETENTION_MATURE_HELP,
  RETENTION_ROW_LABELS,
  STEP_STATS_INTERPRETATION,
  STEP_STATS_WARNING,
  TODAY_COLUMN_LABELS,
  collectionRecommendationNote,
  scopeNote,
} from "./fsrsStatsText";
import styles from "./FsrsStatsPanel.module.css";

const LEARNING_ROWS = 5;
const MIN_RETENTION = 0.7;
const MAX_RETENTION = 0.98;

function clampRetention(value: number): number {
  return Math.min(MAX_RETENTION, Math.max(MIN_RETENTION, value));
}

function message(caught: unknown): string {
  return caught instanceof Error ? caught.message : "Could not load FSRS stats.";
}

export function FsrsStatsPanel({ instance, active }: PanelProps) {
  const { client, events } = useServices();
  const [initialPreferences] = useState(loadFsrsStatsPreferences);
  const [presets, setPresets] = useState<PresetOut[]>([]);
  const [scope, setScope] = useState<FsrsStatsScope>(initialPreferences.scope);
  const [presetId, setPresetId] = useState<string | null>(
    initialPreferences.presetId,
  );
  const [range, setRange] = useState<FsrsStatsRange>(
    initialPreferences.range,
  );
  const [desiredRetention, setDesiredRetention] = useState<number | null>(null);
  const [report, setReport] = useState<StepsStatsOut | null>(null);
  const [enabled, setEnabled] = useState(
    () => loadSchedulingTools().tools["steps-stats"],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await client.listPresets();
        if (cancelled) {
          return;
        }
        setPresets(list);
        setPresetId((current) => {
          if (current && list.some((preset) => preset.preset_id === current)) {
            return current;
          }
          return list[0]?.preset_id ?? null;
        });
      } catch (caught) {
        if (!cancelled) {
          setError(message(caught));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    if (active) {
      setEnabled(loadSchedulingTools().tools["steps-stats"]);
    }
  }, [active]);

  useEffect(() => {
    if (scope === "preset") {
      const preset = presets.find(
        (candidate) => candidate.preset_id === presetId,
      );
      setDesiredRetention(
        preset ? clampRetention(preset.desired_retention) : null,
      );
    } else {
      // Collection scope starts from the default preset, which only the
      // backend knows; the first report fills the input.
      setDesiredRetention(null);
    }
  }, [presets, presetId, scope]);

  useEffect(() => {
    if (report && report.scope === scope && desiredRetention === null) {
      setDesiredRetention(clampRetention(report.desired_retention));
    }
  }, [desiredRetention, report, scope]);

  useEffect(() => {
    saveFsrsStatsPreferences({ scope, presetId, range });
  }, [presetId, range, scope]);

  const canLoad =
    enabled && (scope === "collection" || presetId !== null);

  const load = useCallback(async () => {
    if (!canLoad) {
      return;
    }
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const result = await client.getStepsStats({
        scope,
        presetId: presetId ?? undefined,
        range,
        desiredRetention: desiredRetention ?? undefined,
      });
      if (request === requestRef.current) {
        setReport(result);
        setError(null);
      }
    } catch (caught) {
      if (request === requestRef.current) {
        setError(message(caught));
      }
    } finally {
      if (request === requestRef.current) {
        setLoading(false);
      }
    }
  }, [canLoad, client, desiredRetention, presetId, range, scope]);

  useEffect(() => {
    if (!canLoad) {
      setReport(null);
      return;
    }
    const timer = setTimeout(() => {
      void load();
    }, 300);
    return () => clearTimeout(timer);
  }, [canLoad, desiredRetention, load, range, scope]);

  useEffect(() => {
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

  const preset = presets.find((candidate) => candidate.preset_id === presetId);
  const rows = report?.rows ?? [];
  const hasData = rows.some((row) => row.available);
  const todayCell = report?.today_table[0];
  const studiedToday = todayCell
    ? todayCell.passed_reviews + todayCell.flunked_reviews
    : 0;

  return (
    <section
      className={styles.panel}
      data-testid="fsrs-stats-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <div>
          <h1>FSRS Stats</h1>
          <p>Short-term memory, retention, and recommended learning steps.</p>
        </div>
        <div className={styles.headerActions}>
          <button className={styles.ghost} type="button" onClick={() => void load()}>
            Refresh
          </button>
          <HelpButton
            topic="fsrs-stats"
            subject="FSRS Stats"
            hint="Short-term retention, stability, and recommended learning and relearning steps for one preset or the whole collection."
          />
        </div>
      </header>

      {!enabled ? (
        <p className={styles.notice}>
          Steps stats is turned off. Enable <strong>Settings → Scheduling tools →
          Steps stats</strong>, then reopen this window.
        </p>
      ) : (
        <>
          <div className={styles.controls}>
            <fieldset className={styles.field}>
              <legend>Scope</legend>
              <span className={styles.radios}>
                <label>
                  <input
                    type="radio"
                    name="fsrs-stats-scope"
                    checked={scope === "preset"}
                    onChange={() => setScope("preset")}
                  />
                  This preset
                </label>
                <label>
                  <input
                    type="radio"
                    name="fsrs-stats-scope"
                    checked={scope === "collection"}
                    onChange={() => setScope("collection")}
                  />
                  All presets (collection)
                </label>
              </span>
            </fieldset>
            {scope === "preset" ? (
              <label className={styles.field}>
                <span>Preset</span>
                <select
                  aria-label="Preset"
                  value={presetId ?? ""}
                  onChange={(event) => setPresetId(event.target.value || null)}
                >
                  {presets.length === 0 ? <option value="">No presets</option> : null}
                  {presets.map((candidate) => (
                    <option key={candidate.preset_id} value={candidate.preset_id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className={styles.field}>
              <span>Steps range</span>
              <select
                aria-label="Steps range"
                value={range}
                onChange={(event) =>
                  setRange(event.target.value as FsrsStatsRange)
                }
              >
                <option value="1m">Last month</option>
                <option value="1y">Last year</option>
                <option value="all">All time</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>Desired retention</span>
              <NumberInput
                aria-label="Desired retention"
                value={desiredRetention ?? 0.9}
                fallback={0.9}
                min={MIN_RETENTION}
                max={MAX_RETENTION}
                step={0.01}
                onChange={(value) => setDesiredRetention(clampRetention(value))}
              />
            </label>
          </div>

          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {loading ? <p className={styles.muted}>Calculating…</p> : null}

          {report ? (
            <p className={styles.scope}>
              {scopeNote(
                report.scope,
                report.preset_name,
                report.basis_preset_name,
              )}
            </p>
          ) : preset ? (
            <p className={styles.scope}>
              {scopeNote("preset", preset.name, preset.name)}
            </p>
          ) : null}

          {report ? (
            <section className={styles.section}>
              <h2>Today</h2>
              {studiedToday === 0 ? (
                <p className={styles.muted}>No cards have been studied today.</p>
              ) : null}
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Today</th>
                      {report.today_table.map((cell) => (
                        <th key={cell.key}>{TODAY_COLUMN_LABELS[cell.key]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">True retention</th>
                      {report.today_table.map((cell) => (
                        <td key={cell.key}>{formatPercent(cell.true_retention)}</td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">
                        Supermature rate (≥ {report.supermature_threshold_days} d)
                      </th>
                      {report.today_table.map((cell) => (
                        <td key={cell.key}>{formatPercent(cell.supermature_rate)}</td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">Passed reviews</th>
                      {report.today_table.map((cell) => (
                        <td key={cell.key}>{cell.passed_reviews}</td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">Flunked reviews</th>
                      {report.today_table.map((cell) => (
                        <td key={cell.key}>{cell.flunked_reviews}</td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">New cards learned</th>
                      {report.today_table.map((cell) => (
                        <td key={cell.key}>{cell.new_cards_learned}</td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">Cards relearned</th>
                      {report.today_table.map((cell) => (
                        <td key={cell.key}>{cell.cards_relearned}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {report ? (
            <section className={styles.section}>
              <h2>Retention</h2>
              <p className={styles.sectionHint}>{RETENTION_HELP}</p>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th rowSpan={3}>Past</th>
                      <th colSpan={9}>Reviews on cards</th>
                      <th colSpan={2}>Cards</th>
                    </tr>
                    <tr>
                      <th colSpan={3}>Young (interval &lt; 21 d)</th>
                      <th colSpan={3}>Mature (interval ≥ 21 d)</th>
                      <th colSpan={3}>Total</th>
                      <th rowSpan={2}>Learned</th>
                      <th rowSpan={2}>Relearned</th>
                    </tr>
                    <tr>
                      <th>Pass</th>
                      <th>Fail</th>
                      <th>Retention</th>
                      <th>Pass</th>
                      <th>Fail</th>
                      <th>Retention</th>
                      <th>Pass</th>
                      <th>Fail</th>
                      <th>Retention</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.retention.map((row) => (
                      <tr key={row.key}>
                        <td className={styles.state}>
                          {RETENTION_ROW_LABELS[row.key]}
                        </td>
                        <td>{row.young_passed}</td>
                        <td>{row.young_failed}</td>
                        <td>{formatPercent(row.young)}</td>
                        <td>{row.mature_passed}</td>
                        <td>{row.mature_failed}</td>
                        <td>{formatPercent(row.mature)}</td>
                        <td>{row.total_passed}</td>
                        <td>{row.total_failed}</td>
                        <td>{formatPercent(row.total)}</td>
                        <td>{row.learned}</td>
                        <td>{row.relearned}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.sectionHint}>{RETENTION_MATURE_HELP}</p>
            </section>
          ) : null}

          {report ? (
            <section className={styles.section}>
              <h2>FSRS Stats</h2>
              <table className={styles.summaryTable}>
                <tbody>
                  <tr>
                    <th scope="row">Studied cards</th>
                    <td>{report.summary.studied_cards} cards</td>
                  </tr>
                  <tr>
                    <th scope="row">Total review time</th>
                    <td>{formatHours(report.summary.total_review_time_seconds)}</td>
                  </tr>
                  <tr>
                    <th scope="row">Knowledge acquisition rate</th>
                    <td>
                      {formatCardsPerHour(
                        report.summary.knowledge_acquisition_rate,
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
              <details className={styles.interpretation}>
                <summary>Interpretation</summary>
                <ul>
                  {FSRS_STATS_INTERPRETATION.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
            </section>
          ) : null}

          {scope === "collection" && report ? (
            <p className={styles.notice}>
              {collectionRecommendationNote(report.basis_preset_name)}
            </p>
          ) : null}

          {report ? (
            <section className={styles.section}>
              <h2>Steps Stats</h2>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th rowSpan={2}>State</th>
                      <th rowSpan={2}>First ratings</th>
                      <th colSpan={7}>Delay And Retention Distribution</th>
                      <th colSpan={3}>Summary</th>
                    </tr>
                    <tr>
                      <th>
                        R̄<sub>1</sub>
                      </th>
                      <th>
                        T<sub>25</sub>
                      </th>
                      <th>
                        R̄<sub>2</sub>
                      </th>
                      <th>
                        T<sub>50</sub>
                      </th>
                      <th>
                        R̄<sub>3</sub>
                      </th>
                      <th>
                        T<sub>75</sub>
                      </th>
                      <th>
                        R̄<sub>4</sub>
                      </th>
                      <th>R̄</th>
                      <th>Stability</th>
                      <th>Reviews</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.key}>
                        {index === 0 ? (
                          <td className={styles.state} rowSpan={LEARNING_ROWS}>
                            Learning
                          </td>
                        ) : null}
                        {row.key === "lapse" ? (
                          <td className={styles.state}>Relearning</td>
                        ) : null}
                        <td className={`${styles.rating} ${styles[FIRST_RATING_TONES[row.key]]}`}>
                          {FIRST_RATING_LABELS[row.key]}
                        </td>
                        <td>{formatPercent(row.r1)}</td>
                        <td>{formatDelaySeconds(row.delay_q1_seconds)}</td>
                        <td>{formatPercent(row.r2)}</td>
                        <td>{formatDelaySeconds(row.delay_q2_seconds)}</td>
                        <td>{formatPercent(row.r3)}</td>
                        <td>{formatDelaySeconds(row.delay_q3_seconds)}</td>
                        <td>{formatPercent(row.r4)}</td>
                        <td>{formatPercent(row.retention)}</td>
                        <td>{formatDelaySeconds(row.stability_seconds)}</td>
                        <td>{row.available ? row.count : "N/A"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {hasData ? (
                <div className={styles.recommendations}>
                  <p>
                    <strong>Recommended learning steps:</strong>{" "}
                    {formatLearningSteps(report.learning)}
                  </p>
                  <p>
                    <strong>Recommended relearning steps:</strong>{" "}
                    {formatRelearningStep(report.relearning)}
                  </p>
                  <p className={styles.warning}>
                    <strong>Warning:</strong> {STEP_STATS_WARNING}
                  </p>
                </div>
              ) : (
                <p className={styles.notice}>
                  Not enough learning reviews in this range. Review more cards
                  through their learning steps, or choose a wider range.
                </p>
              )}

              <details className={styles.interpretation}>
                <summary>Interpretation</summary>
                <ul>
                  {STEP_STATS_INTERPRETATION.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
            </section>
          ) : null}
        </>
      )}
    </section>
  );
}

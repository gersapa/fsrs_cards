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

/** Keeps the table's missing-value style in one place without changing the formatters. */
function StatText({ text }: { text: string }) {
  return text === "N/A" ? <span className={styles.na}>{text}</span> : <>{text}</>;
}

/** A true-retention cell with a small meter under the percentage. */
function PercentCell({ value }: { value: number | null }) {
  const text = formatPercent(value);
  const filled =
    value === null || !Number.isFinite(value)
      ? null
      : Math.min(100, Math.max(0, value * 100));
  return (
    <>
      <span className={styles.pct}>
        {text === "N/A" ? <span className={styles.na}>{text}</span> : text}
      </span>
      {filled === null ? null : (
        <span className={styles.meter} aria-hidden="true">
          <i style={{ width: `${filled}%` }} />
        </span>
      )}
    </>
  );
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
      <div className={styles.panelInner}>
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
            <div className={styles.settings}>
              <div className={styles.settingsHead}>
                <span className={styles.settingsLabel}>Report settings</span>
                {report ? (
                  <span className={styles.settingsScope}>
                    {scopeNote(
                      report.scope,
                      report.preset_name,
                      report.basis_preset_name,
                    )}
                  </span>
                ) : preset ? (
                  <span className={styles.settingsScope}>
                    {scopeNote("preset", preset.name, preset.name)}
                  </span>
                ) : null}
              </div>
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
            </div>

            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
            {loading ? <p className={styles.muted}>Calculating…</p> : null}

            {report ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Today</h2>
                </div>
                <div className={styles.sectionBody}>
                  {studiedToday === 0 ? (
                    <p className={styles.muted}>No cards have been studied today.</p>
                  ) : null}
                  <div className={styles.tableWrap}>
                    <table className={`${styles.table} ${styles.todayTable}`}>
                      <thead>
                        <tr>
                          <th scope="col">
                            <span className={styles.srOnly}>Metric</span>
                          </th>
                          {report.today_table.map((cell) => (
                            <th key={cell.key}>{TODAY_COLUMN_LABELS[cell.key]}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th scope="row">True retention</th>
                          {report.today_table.map((cell) => (
                            <td key={cell.key} className={styles.em}>
                              <StatText text={formatPercent(cell.true_retention)} />
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row">
                            Supermature rate (≥ {report.supermature_threshold_days} d)
                          </th>
                          {report.today_table.map((cell) => (
                            <td key={cell.key} className={styles.em}>
                              <StatText text={formatPercent(cell.supermature_rate)} />
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row">Passed reviews</th>
                          {report.today_table.map((cell) => (
                            <td key={cell.key} className={styles.soft}>
                              {cell.passed_reviews}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row">Flunked reviews</th>
                          {report.today_table.map((cell) => (
                            <td key={cell.key} className={styles.soft}>
                              {cell.flunked_reviews}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row">New cards learned</th>
                          {report.today_table.map((cell) => (
                            <td key={cell.key} className={styles.soft}>
                              {cell.new_cards_learned}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row">Cards relearned</th>
                          {report.today_table.map((cell) => (
                            <td key={cell.key} className={styles.soft}>
                              {cell.cards_relearned}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            ) : null}

            {report ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Retention</h2>
                </div>
                <div className={styles.sectionBody}>
                  <p className={styles.sectionHint}>{RETENTION_HELP}</p>
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th rowSpan={3}>Past</th>
                          <th colSpan={9} className={`${styles.group} ${styles.sep}`}>
                            Reviews on cards
                          </th>
                          <th colSpan={2} className={`${styles.group} ${styles.sep}`}>
                            Cards
                          </th>
                        </tr>
                        <tr>
                          <th colSpan={3} className={`${styles.subgroup} ${styles.sep}`}>
                            Young (interval &lt; 21 d)
                          </th>
                          <th colSpan={3} className={`${styles.subgroup} ${styles.sep}`}>
                            Mature (interval ≥ 21 d)
                          </th>
                          <th colSpan={3} className={`${styles.subgroup} ${styles.sep}`}>
                            Total
                          </th>
                          <th rowSpan={2} className={`${styles.leaf} ${styles.sep}`}>
                            Learned
                          </th>
                          <th rowSpan={2} className={styles.leaf}>
                            Relearned
                          </th>
                        </tr>
                        <tr>
                          <th className={`${styles.leaf} ${styles.sep}`}>Pass</th>
                          <th className={styles.leaf}>Fail</th>
                          <th className={styles.leaf}>Retention</th>
                          <th className={`${styles.leaf} ${styles.sep}`}>Pass</th>
                          <th className={styles.leaf}>Fail</th>
                          <th className={styles.leaf}>Retention</th>
                          <th className={`${styles.leaf} ${styles.sep}`}>Pass</th>
                          <th className={styles.leaf}>Fail</th>
                          <th className={styles.leaf}>Retention</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.retention.map((row) => (
                          <tr key={row.key}>
                            <td className={styles.state}>
                              {RETENTION_ROW_LABELS[row.key]}
                            </td>
                            <td className={`${styles.sep} ${styles.soft}`}>
                              {row.young_passed}
                            </td>
                            <td className={styles.soft}>{row.young_failed}</td>
                            <td className={styles.em}>
                              <PercentCell value={row.young} />
                            </td>
                            <td className={`${styles.sep} ${styles.soft}`}>
                              {row.mature_passed}
                            </td>
                            <td className={styles.soft}>{row.mature_failed}</td>
                            <td className={styles.em}>
                              <PercentCell value={row.mature} />
                            </td>
                            <td className={`${styles.sep} ${styles.soft}`}>
                              {row.total_passed}
                            </td>
                            <td className={styles.soft}>{row.total_failed}</td>
                            <td className={styles.em}>
                              <PercentCell value={row.total} />
                            </td>
                            <td className={styles.sep}>{row.learned}</td>
                            <td>{row.relearned}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className={styles.sectionHint}>{RETENTION_MATURE_HELP}</p>
                </div>
              </section>
            ) : null}

            {report ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>FSRS Stats</h2>
                </div>
                <div className={styles.sectionBody}>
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
                </div>
              </section>
            ) : null}

            {report ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Steps Stats</h2>
                </div>
                <div className={styles.sectionBody}>
                  {scope === "collection" ? (
                    <p className={styles.notice}>
                      {collectionRecommendationNote(report.basis_preset_name)}
                    </p>
                  ) : null}
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th rowSpan={2} className={styles.rowHead}>State</th>
                          <th rowSpan={2} className={styles.rowHead}>
                            First ratings
                          </th>
                          <th colSpan={7} className={`${styles.group} ${styles.sep}`}>
                            Delay and retention distribution
                          </th>
                          <th colSpan={3} className={`${styles.group} ${styles.sep}`}>
                            Summary
                          </th>
                        </tr>
                        <tr>
                          <th className={`${styles.leaf} ${styles.sep}`}>
                            R̄<sub>1</sub>
                          </th>
                          <th className={styles.leaf}>
                            T<sub>25</sub>
                          </th>
                          <th className={styles.leaf}>
                            R̄<sub>2</sub>
                          </th>
                          <th className={styles.leaf}>
                            T<sub>50</sub>
                          </th>
                          <th className={styles.leaf}>
                            R̄<sub>3</sub>
                          </th>
                          <th className={styles.leaf}>
                            T<sub>75</sub>
                          </th>
                          <th className={styles.leaf}>
                            R̄<sub>4</sub>
                          </th>
                          <th className={`${styles.leaf} ${styles.sep}`}>R̄</th>
                          <th className={styles.leaf}>Stability</th>
                          <th className={styles.leaf}>Reviews</th>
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
                            <td
                              className={`${styles.rating} ${styles.ratingCell} ${styles[FIRST_RATING_TONES[row.key]]}`}
                            >
                              {FIRST_RATING_LABELS[row.key]}
                            </td>
                            <td className={`${styles.sep} ${styles.em}`}>
                              <StatText text={formatPercent(row.r1)} />
                            </td>
                            <td className={styles.delay}>
                              <StatText text={formatDelaySeconds(row.delay_q1_seconds)} />
                            </td>
                            <td className={styles.em}>
                              <StatText text={formatPercent(row.r2)} />
                            </td>
                            <td className={styles.delay}>
                              <StatText text={formatDelaySeconds(row.delay_q2_seconds)} />
                            </td>
                            <td className={styles.em}>
                              <StatText text={formatPercent(row.r3)} />
                            </td>
                            <td className={styles.delay}>
                              <StatText text={formatDelaySeconds(row.delay_q3_seconds)} />
                            </td>
                            <td className={styles.em}>
                              <StatText text={formatPercent(row.r4)} />
                            </td>
                            <td className={`${styles.sep} ${styles.em}`}>
                              <StatText text={formatPercent(row.retention)} />
                            </td>
                            <td className={styles.delay}>
                              <StatText text={formatDelaySeconds(row.stability_seconds)} />
                            </td>
                            <td className={styles.soft}>
                              <StatText
                                text={row.available ? String(row.count) : "N/A"}
                              />
                            </td>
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
                </div>
              </section>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

import {
  FsrsCardsApiError,
  type DeckOut,
  type SimulationForecastOut,
  type SimulationRetentionOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { BarChart, ChartLegend, type BarSeries } from "../../charts/charts";
import { deckPathLabel } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import {
  buildForecastRequest,
  buildRetentionRequest,
  DEFAULT_DAILY_BUDGET_MINUTES,
  DEFAULT_RETENTIONS,
  DEFAULT_SIMULATION_CONTROLS,
  forecastChart,
  forecastSignature,
  formatDuration,
  formatRetention,
  hasFeasibleRetention,
  SIMULATION_HORIZONS,
  summarizeForecast,
  type SimulationControls,
} from "./simulationModel";
import styles from "./SimulationPanel.module.css";

function errorText(caught: unknown): string {
  if (caught instanceof FsrsCardsApiError || caught instanceof Error) {
    return caught.message;
  }
  return "The simulation request failed.";
}

export function SimulationPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [controls, setControls] = useState<SimulationControls>(
    DEFAULT_SIMULATION_CONTROLS,
  );
  const [forecast, setForecast] = useState<SimulationForecastOut | null>(null);
  const [forecastResultSignature, setForecastResultSignature] = useState<
    string | null
  >(null);
  const [forecastEpoch, setForecastEpoch] = useState(0);
  const [forecastBusy, setForecastBusy] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [retention, setRetention] = useState<SimulationRetentionOut | null>(
    null,
  );
  const [retentionResultSignature, setRetentionResultSignature] = useState<
    string | null
  >(null);
  const [retentionEpoch, setRetentionEpoch] = useState(0);
  const [retentionBusy, setRetentionBusy] = useState(false);
  const [retentionError, setRetentionError] = useState<string | null>(null);
  const [retentions, setRetentions] = useState<number[]>([
    ...DEFAULT_RETENTIONS,
  ]);
  const [budgetMinutes, setBudgetMinutes] = useState(
    DEFAULT_DAILY_BUDGET_MINUTES,
  );
  const [dataEpoch, setDataEpoch] = useState(0);
  const forecastGeneration = useRef(0);
  const retentionGeneration = useRef(0);
  const autoRan = useRef(false);

  const update = useCallback((patch: Partial<SimulationControls>) => {
    setControls((current) => ({ ...current, ...patch }));
  }, []);

  useEffect(() => {
    let disposed = false;
    void client
      .listDecks()
      .then((next) => {
        if (!disposed) {
          setDecks(next);
        }
      })
      .catch(() => {
        if (!disposed) {
          setDecks([]);
        }
      });
    return () => {
      disposed = true;
    };
  }, [client]);

  useEffect(() => {
    const reloadDecks = () => {
      void client
        .listDecks()
        .then(setDecks)
        .catch(() => setDecks([]));
    };
    return events.on("decks.changed", reloadDecks);
  }, [client, events]);

  useEffect(() => {
    const bump = () => setDataEpoch((value) => value + 1);
    const unsubscribe = [
      events.on("cards.changed", bump),
      events.on("review.submitted", bump),
      events.on("review.undone", bump),
      events.on("settings.changed", bump),
      events.on("library.changed", bump),
      events.on("decks.changed", bump),
    ];
    return () => {
      for (const stop of unsubscribe) {
        stop();
      }
    };
  }, [events]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const deckOptions = useMemo(
    () =>
      decks.map((deck) => ({
        id: deck.deck_id,
        label: deckPathLabel(deck, deckById),
      })),
    [decks, deckById],
  );

  const runForecast = useCallback(async () => {
    const generation = forecastGeneration.current + 1;
    forecastGeneration.current = generation;
    const epoch = dataEpoch;
    const signature = forecastSignature(controls);
    setForecastBusy(true);
    setForecastError(null);
    try {
      const next = await client.simulationForecast(
        buildForecastRequest(controls),
      );
      if (generation !== forecastGeneration.current) {
        return;
      }
      setForecast(next);
      setForecastResultSignature(signature);
      setForecastEpoch(epoch);
    } catch (caught) {
      if (generation === forecastGeneration.current) {
        setForecastError(errorText(caught));
      }
    } finally {
      if (generation === forecastGeneration.current) {
        setForecastBusy(false);
      }
    }
  }, [client, controls, dataEpoch]);

  useEffect(() => {
    if (autoRan.current) {
      return;
    }
    autoRan.current = true;
    void runForecast();
  }, [runForecast]);

  const retentionSignature = useMemo(
    () =>
      JSON.stringify([
        forecastSignature(controls),
        retentions,
        budgetMinutes,
      ]),
    [controls, retentions, budgetMinutes],
  );

  const runRetention = useCallback(async () => {
    if (retentions.length < 2) {
      setRetentionError("Choose at least two retention values.");
      return;
    }
    const generation = retentionGeneration.current + 1;
    retentionGeneration.current = generation;
    const epoch = dataEpoch;
    setRetentionBusy(true);
    setRetentionError(null);
    try {
      const next = await client.simulationRetention(
        buildRetentionRequest(controls, retentions, budgetMinutes),
      );
      if (generation !== retentionGeneration.current) {
        return;
      }
      setRetention(next);
      setRetentionResultSignature(retentionSignature);
      setRetentionEpoch(epoch);
    } catch (caught) {
      if (generation === retentionGeneration.current) {
        setRetentionError(errorText(caught));
      }
    } finally {
      if (generation === retentionGeneration.current) {
        setRetentionBusy(false);
      }
    }
  }, [
    client,
    controls,
    dataEpoch,
    retentions,
    budgetMinutes,
    retentionSignature,
  ]);

  const currentSignature = forecastSignature(controls);
  const forecastStale =
    forecast !== null &&
    (forecastResultSignature !== currentSignature ||
      forecastEpoch !== dataEpoch);
  const retentionStale =
    retention !== null &&
    (retentionResultSignature !== retentionSignature ||
      retentionEpoch !== dataEpoch);

  const chart = useMemo(
    () => (forecast === null ? null : forecastChart(forecast)),
    [forecast],
  );
  const summary = useMemo(
    () => (forecast === null ? null : summarizeForecast(forecast)),
    [forecast],
  );
  const series: BarSeries[] = useMemo(
    () =>
      chart === null
        ? []
        : [
            {
              label: "New",
              color: "var(--chart-blue)",
              values: chart.newValues,
            },
            {
              label: "Learning",
              color: "var(--chart-orange)",
              values: chart.learningValues,
            },
            {
              label: "Reviews",
              color: "var(--chart-green)",
              values: chart.reviewValues,
            },
          ],
    [chart],
  );
  const labels = useMemo(
    () => (chart === null ? [] : chart.labels.map((label) => label.slice(5))),
    [chart],
  );

  const toggleRetention = (value: number) => {
    setRetentions((current) => {
      const next = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
      return [...next].sort((left, right) => left - right);
    });
  };

  return (
    <section
      className={styles.panel}
      data-testid="simulation-panel"
      aria-label={instance.title}
      aria-busy={forecastBusy}
    >
      <header className={styles.header}>
        <h2 className={styles.title}>Simulation</h2>
        <span className={styles.readOnly}>Read-only</span>
        <span className={styles.spacer} />
        <HelpButton
          topic="simulation"
          hint="Forecast workload and compare retention without changing the schedule."
          subject="Simulation"
        />
      </header>

      <div className={styles.controls}>
        <label className={styles.field}>
          <span className={styles.label}>Scope</span>
          <select
            aria-label="Simulation scope"
            value={controls.deckId ?? ""}
            onChange={(event) =>
              update({ deckId: event.target.value || null })
            }
          >
            <option value="">All decks</option>
            {deckOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={`${styles.field} ${styles.queryField}`}>
          <span className={styles.label}>Query</span>
          <input
            aria-label="Simulation query"
            placeholder="Browser query (optional)"
            value={controls.query}
            onChange={(event) => update({ query: event.target.value })}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Horizon</span>
          <select
            aria-label="Simulation horizon"
            value={controls.horizonDays}
            onChange={(event) =>
              update({ horizonDays: Number(event.target.value) })
            }
          >
            {SIMULATION_HORIZONS.map((days) => (
              <option key={days} value={days}>
                {days} days
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Outcomes</span>
          <select
            aria-label="Simulation outcomes"
            value={controls.ratings}
            onChange={(event) =>
              update({
                ratings: event.target.value as SimulationControls["ratings"],
              })
            }
          >
            <option value="good">Good</option>
            <option value="profile">Profile</option>
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Engine</span>
          <select
            aria-label="Simulation engine"
            value={controls.engine}
            onChange={(event) =>
              update({
                engine: event.target.value as SimulationControls["engine"],
              })
            }
          >
            <option value="schedule">Schedule</option>
            <option value="upstream">Upstream</option>
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Seed</span>
          <input
            type="number"
            min={0}
            aria-label="Simulation seed"
            disabled={controls.ratings !== "profile"}
            value={controls.seed}
            onChange={(event) =>
              update({ seed: Number(event.target.value) || 0 })
            }
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Replicates</span>
          <input
            type="number"
            min={1}
            max={10}
            aria-label="Simulation replicates"
            disabled={
              controls.ratings !== "profile" ||
              controls.engine === "upstream"
            }
            value={controls.replicates}
            onChange={(event) =>
              update({
                replicates: Math.min(
                  10,
                  Math.max(1, Number(event.target.value) || 1),
                ),
              })
            }
          />
        </label>
        <div className={styles.actions}>
          <button
            className={styles.primary}
            type="button"
            data-testid="simulation-run"
            disabled={forecastBusy}
            onClick={() => void runForecast()}
          >
            {forecastBusy ? "Running…" : "Run forecast"}
          </button>
        </div>
      </div>

      {forecastError !== null ? (
        <p className={styles.error} role="alert">
          {forecastError}
        </p>
      ) : null}
      {forecastStale ? (
        <p className={styles.stale} role="status">
          Scope, settings, or the library changed. Run again to update the
          forecast.
        </p>
      ) : null}

      {forecast === null ? (
        <p className={styles.status} role="status">
          {forecastBusy ? "Running forecast…" : "Run a forecast to begin."}
        </p>
      ) : (
        <>
          {forecast.truncated ? (
            <div className={styles.warning} role="alert">
              <strong>Truncated horizon.</strong>{" "}
              {forecast.backlog_at_end} review(s) remain after the horizon and{" "}
              {forecast.pending_new_at_end} new card(s) were not introduced.
              This scenario is not feasible.
            </div>
          ) : null}
          <div className={styles.tiles} data-testid="simulation-summary">
            <div className={styles.tile}>
              <span className={styles.tileLabel}>Total reviews</span>
              <span className={styles.tileValue}>
                {forecast.total_reviews.toLocaleString()}
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.tileLabel}>Mean / day</span>
              <span className={styles.tileValue}>
                {forecast.mean_reviews_per_day.toFixed(1)}
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.tileLabel}>Peak / day</span>
              <span className={styles.tileValue}>
                {forecast.peak_reviews_per_day.toLocaleString()}
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.tileLabel}>Total time</span>
              <span className={styles.tileValue}>
                {formatDuration(forecast.total_seconds)}
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.tileLabel}>Overloaded days</span>
              <span className={styles.tileValue}>
                {forecast.overloaded_days.length}
              </span>
            </div>
          </div>

          {chart !== null ? (
            <div className={styles.chart} data-testid="simulation-chart">
              <BarChart
                labels={labels}
                series={series}
                overlay={chart.staticDue ?? undefined}
                overlayLabel="Due (static)"
                overlayMax={chart.maxValue}
                maxValue={chart.maxValue}
                labelEvery={chart.labelEvery}
                height={190}
              />
              <ChartLegend
                direction="row"
                items={[
                  { label: "New", color: "var(--chart-blue)" },
                  { label: "Learning", color: "var(--chart-orange)" },
                  { label: "Reviews", color: "var(--chart-green)" },
                  ...(chart.staticDue === null
                    ? []
                    : [
                        {
                          label: "Due (static)",
                          color: "var(--text-secondary)",
                        },
                      ]),
                ]}
              />
            </div>
          ) : null}

          <p className={styles.assumptions}>
            {forecast.method === "upstream"
              ? "Upstream engine"
              : "Schedule engine"}{" "}
            ·{" "}
            {forecast.assumptions.ratings === "profile"
              ? "Profile outcomes"
              : "Good outcomes"}{" "}
            · {forecast.card_count.toLocaleString()} active cards · seed{" "}
            {forecast.assumptions.seed ?? "random"} ·{" "}
            {forecast.assumptions.replicates} replicate(s) · reviews at{" "}
            {String(forecast.assumptions.review_hour_local).padStart(2, "0")}
            :00 · fuzzing {forecast.assumptions.fuzzing ? "on" : "off"}
          </p>
          {forecast.method === "upstream" ? (
            <p className={styles.note}>
              The upstream engine samples its learner profile, ignores the
              exact step delays and timezone/DST, and does not average
              replicates. Schedule results are the product forecast.
            </p>
          ) : null}
          {forecast.assumptions.notes.length > 0 ? (
            <p className={styles.note}>
              {forecast.assumptions.notes.join(" ")}
            </p>
          ) : null}
        </>
      )}

      <section className={styles.retentionSection}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>Retention comparison</h3>
          <span className={styles.spacer} />
          <label className={styles.budgetField}>
            <span className={styles.label}>Daily budget (minutes)</span>
            <input
              type="number"
              min={1}
              max={1440}
              aria-label="Daily budget minutes"
              value={budgetMinutes}
              onChange={(event) =>
                setBudgetMinutes(
                  Math.min(
                    1440,
                    Math.max(1, Number(event.target.value) || 1),
                  ),
                )
              }
            />
          </label>
          <button
            className={styles.secondary}
            type="button"
            data-testid="simulation-retention-run"
            disabled={retentionBusy || retentions.length < 2}
            onClick={() => void runRetention()}
          >
            {retentionBusy ? "Comparing…" : "Compare retentions"}
          </button>
        </div>
        <div className={styles.retentionOptions}>
          {DEFAULT_RETENTIONS.map((value) => (
            <label key={value} className={styles.checkbox}>
              <input
                type="checkbox"
                checked={retentions.includes(value)}
                onChange={() => toggleRetention(value)}
              />
              <span>{formatRetention(value)}</span>
            </label>
          ))}
          <span className={styles.note}>
            Uses the forecast&apos;s horizon, scope, and outcome mode.
          </span>
        </div>

        {retentionError !== null ? (
          <p className={styles.error} role="alert">
            {retentionError}
          </p>
        ) : null}
        {retentionStale ? (
          <p className={styles.stale} role="status">
            Scope, settings, budget, or the selected retentions changed. Compare
            again to update.
          </p>
        ) : null}
        {retention === null ? (
          <p className={styles.status} role="status">
            {retentionBusy
              ? "Comparing retention workloads…"
              : "Compare a retention grid against the daily budget."}
          </p>
        ) : (
          <>
            <p className={styles.recommendation}>
              {hasFeasibleRetention(retention)
                ? `Budget recommendation: ${formatRetention(
                    retention.recommended.retention,
                  )} retention.`
                : "No retention in the grid meets the daily budget; the lowest-work point is shown."}
            </p>
            <table
              className={styles.table}
              data-testid="simulation-retention-table"
            >
              <thead>
                <tr>
                  <th scope="col">Retention</th>
                  <th scope="col">Feasible</th>
                  <th scope="col">Mean / day</th>
                  <th scope="col">Peak / day</th>
                  <th scope="col">Total</th>
                  <th scope="col">Time</th>
                </tr>
              </thead>
              <tbody>
                {retention.points.map((point) => (
                  <tr key={point.retention}>
                    <th scope="row">{formatRetention(point.retention)}</th>
                    <td>{point.feasible ? "Yes" : "No"}</td>
                    <td>{point.mean_reviews_per_day.toFixed(1)}</td>
                    <td>{point.peak_reviews_per_day.toLocaleString()}</td>
                    <td>{point.total_reviews.toLocaleString()}</td>
                    <td>{formatDuration(point.total_seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </section>
  );
}

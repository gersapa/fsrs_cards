import type { DeckOut, PlanOut, SettingsOut } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./PlannerPanel.module.css";

function localInput(value: Date): string {
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(
    value.getDate(),
  )}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

function dateInput(value: Date): string {
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function defaultTarget(): Date {
  const target = new Date();
  target.setDate(target.getDate() + 10);
  target.setHours(9, 0, 0, 0);
  return target;
}

function percent(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

export function PlannerPanel({ instance }: PanelProps) {
  const { client } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [settings, setSettings] = useState<SettingsOut | null>(null);
  const [selectedDecks, setSelectedDecks] = useState<string[]>([]);
  const [targetLocal, setTargetLocal] = useState(localInput(defaultTarget()));
  const [timezone, setTimezone] = useState("UTC");
  const [label, setLabel] = useState("Exam");
  const [startDay, setStartDay] = useState(dateInput(new Date()));
  const [startBeforeDays, setStartBeforeDays] = useState("");
  const [retention, setRetention] = useState(0.9);
  const [minutesPerDay, setMinutesPerDay] = useState(60);
  const [maxPerDay, setMaxPerDay] = useState("");
  const [includeNew, setIncludeNew] = useState(true);
  const [sessionTime, setSessionTime] = useState("09:00");
  const [allowSecondPass, setAllowSecondPass] = useState(true);
  const [blackoutBeforeDays, setBlackoutBeforeDays] = useState(0);
  const [plan, setPlan] = useState<PlanOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([client.listDecks(), client.getSettings(), client.getLatestPlan()])
      .then(([deckList, settingsResult, latest]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setSettings(settingsResult);
        setTimezone(settingsResult.timezone);
        setPlan(latest);
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(caught instanceof Error ? caught.message : "Could not load planning data.");
        }
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  async function createPlan() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const target = new Date(targetLocal);
      if (Number.isNaN(target.getTime())) {
        throw new Error("Enter a valid target date and time.");
      }
      const startBefore =
        startBeforeDays.trim() === "" ? null : Number(startBeforeDays);
      if (
        startBefore !== null &&
        (!Number.isInteger(startBefore) || startBefore < 1 || startBefore > 3660)
      ) {
        throw new Error("Days before exam must be a whole number between 1 and 3660.");
      }
      if (
        !Number.isInteger(blackoutBeforeDays) ||
        blackoutBeforeDays < 0 ||
        blackoutBeforeDays > 3660
      ) {
        throw new Error("Blackout days must be a whole number between 0 and 3660.");
      }
      const created = await client.createPlan({
        target_at: target.toISOString(),
        target_timezone: timezone,
        label: label || null,
        start_day: startBefore === null ? startDay || null : null,
        available_days: startBefore,
        target_retention: retention,
        include_target_day: false,
        time_per_day_minutes: minutesPerDay,
        max_reviews_per_day: maxPerDay === "" ? null : Number(maxPerDay),
        scope: {
          deck_ids: selectedDecks,
          include_new_cards: includeNew,
          card_ids: [],
          exclude_card_ids: [],
          preset_ids: [],
          tags: [],
          include_subdecks: true,
        },
        blackout_before_target_days: blackoutBeforeDays,
        session_time_local: sessionTime,
        allow_second_pass: allowSecondPass,
      });
      setPlan(created);
      setMessage(`Created plan version ${created.version}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the plan.");
    } finally {
      setBusy(false);
    }
  }

  function changeStartDay(value: string) {
    setStartDay(value);
    if (value) {
      setStartBeforeDays("");
    }
  }

  function changeStartBeforeDays(value: string) {
    setStartBeforeDays(value);
    if (value.trim() !== "") {
      setStartDay("");
    }
  }

  async function replan() {
    if (!plan) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await client.replanPlan(plan.plan_id);
      setPlan(next);
      setMessage(`Replanned to version ${next.version}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not replan.");
    } finally {
      setBusy(false);
    }
  }

  async function resolveStale(resolution: "continue" | "replan") {
    if (!plan) {
      return;
    }
    setBusy(true);
    try {
      const next = await client.resolveStale(plan.plan_id, { resolution });
      setPlan(next);
      setMessage(
        resolution === "continue"
          ? "Continuing with the current plan; it remains marked stale."
          : `Replanned to version ${next.version}.`,
      );
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not resolve staleness.");
    } finally {
      setBusy(false);
    }
  }

  function toggleDeck(deckId: string, checked: boolean) {
    setSelectedDecks((current) =>
      checked ? [...current, deckId] : current.filter((value) => value !== deckId),
    );
  }

  return (
    <section className={styles.panel} data-testid="planner-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <div>
          <h1>Exam planner</h1>
          <p>
            Plans are read-only forecasts over current card states. They never change due
            dates or write reviews.
          </p>
        </div>
        {settings ? (
          <span className={styles.hint}>Study timezone {settings.timezone}</span>
        ) : null}
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      {plan?.stale ? (
        <section className={styles.stale} role="alert">
          <strong>Plan needs a decision</strong>
          <span>
            {plan.stale.reason.replaceAll("_", " ")} · detected{" "}
            {new Date(plan.stale.at).toLocaleString()}
          </span>
          {plan.stale.resolution === "continue" ? (
            <span>Chosen: continue with the current plan.</span>
          ) : (
            <div className={styles.actions}>
              <button className={styles.primary} type="button" onClick={() => void resolveStale("replan")} disabled={busy}>
                Replan now
              </button>
              <button className={styles.ghost} type="button" onClick={() => void resolveStale("continue")} disabled={busy}>
                Continue with current plan
              </button>
            </div>
          )}
        </section>
      ) : null}

      <section className={styles.form}>
        <h2>New plan</h2>
        <div className={styles.row}>
          <label>
            Target date/time
            <input
              type="datetime-local"
              value={targetLocal}
              onChange={(event) => setTargetLocal(event.target.value)}
            />
          </label>
          <label>
            Target timezone
            <input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
          </label>
          <label>
            Label
            <input value={label} onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label>
            Start day
            <input
              type="date"
              value={startDay}
              onChange={(event) => changeStartDay(event.target.value)}
            />
          </label>
          <label>
            Days before exam
            <input
              type="number"
              min={1}
              max={3660}
              placeholder="or pick a date"
              value={startBeforeDays}
              onChange={(event) => changeStartBeforeDays(event.target.value)}
            />
          </label>
        </div>
        <p className={styles.hint}>
          Pick a start day, or enter days before the exam to derive it. Study runs
          through the day before the exam; blackout days are the last N days.
        </p>
        <div className={styles.row}>
          <label>
            Target retention
            <input
              type="number"
              step="0.01"
              min={0.01}
              max={0.99}
              value={retention}
              onChange={(event) => setRetention(Number(event.target.value))}
            />
          </label>
          <label>
            Minutes/day
            <input
              type="number"
              min={1}
              value={minutesPerDay}
              onChange={(event) => setMinutesPerDay(Number(event.target.value))}
            />
          </label>
          <label>
            Max reviews/day
            <input
              type="number"
              min={0}
              placeholder="optional"
              value={maxPerDay}
              onChange={(event) => setMaxPerDay(event.target.value)}
            />
          </label>
          <label>
            Session time
            <input
              type="time"
              value={sessionTime}
              onChange={(event) => setSessionTime(event.target.value)}
            />
          </label>
          <label>
            Blackout days
            <input
              type="number"
              min={0}
              max={3660}
              placeholder="0"
              value={blackoutBeforeDays}
              onChange={(event) => setBlackoutBeforeDays(Number(event.target.value))}
            />
          </label>
        </div>
        <div className={styles.checks}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={includeNew}
              onChange={(event) => setIncludeNew(event.target.checked)}
            />
            Include new cards
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={allowSecondPass}
              onChange={(event) => setAllowSecondPass(event.target.checked)}
            />
            Allow second passes
          </label>
        </div>
        <div className={styles.decks}>
          {decks.map((deck) => (
            <label className={styles.check} key={deck.deck_id}>
              <input
                type="checkbox"
                checked={selectedDecks.includes(deck.deck_id)}
                onChange={(event) => toggleDeck(deck.deck_id, event.target.checked)}
              />
              {deck.name}
            </label>
          ))}
        </div>
        <button className={styles.primary} type="button" onClick={() => void createPlan()} disabled={busy}>
          {busy ? "Planning…" : "Create plan"}
        </button>
      </section>

      {plan ? (
        <section className={styles.result}>
          <div className={styles.resultHeader}>
            <div>
              <h2>Version {plan.version}</h2>
              <p>
                {plan.target_label ?? "Target"} · {new Date(plan.target_at).toLocaleString()} ·{" "}
                {plan.target_timezone}
              </p>
              <p className={styles.hint}>
                Window {plan.start_day} · {plan.available_days} day(s)
              </p>
            </div>
            <button className={styles.ghost} type="button" onClick={() => void replan()} disabled={busy}>
              Replan
            </button>
          </div>

          <div className={styles.tiles}>
            <div className={styles.tile}>
              <span className={styles.label}>Expected recall</span>
              <span className={styles.value}>{percent(plan.forecast.mean)}</span>
              <span className={styles.hint}>
                target {plan.target_retention === null ? "maximize" : percent(plan.target_retention)}
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.label}>10th percentile</span>
              <span className={styles.value}>{percent(plan.forecast.p10)}</span>
              <span className={styles.hint}>coverage {percent(plan.forecast.coverage)}</span>
            </div>
            <div className={styles.tile}>
              <span className={styles.label}>Capacity</span>
              <span className={styles.value}>{plan.capacity.reviews_per_day.toFixed(0)}/day</span>
              <span className={styles.hint}>
                {plan.capacity.confidence} confidence · {plan.capacity.valid_days} valid days
              </span>
            </div>
            <div className={styles.tile}>
              <span className={styles.label}>Feasible</span>
              <span className={plan.feasible ? styles.ok : styles.bad}>
                {plan.feasible ? "Yes" : "No"}
              </span>
              <span className={styles.hint}>
                gap {plan.gap_to_target === null ? "—" : percent(plan.gap_to_target)}
              </span>
            </div>
          </div>

          {plan.all_good_forecast ? (
            <p className={styles.hint}>
              All-good bound: {percent(plan.all_good_forecast.mean)} (not the expected result)
            </p>
          ) : null}

          {plan.warnings.length ? (
            <ul className={styles.warnings}>
              {plan.warnings.map((warning) => (
                <li key={`${warning.kind}-${warning.message}`} data-severity={warning.severity}>
                  <strong>{warning.kind.replaceAll("_", " ")}</strong> {warning.message}
                </li>
              ))}
            </ul>
          ) : null}

          {plan.options.length ? (
            <div className={styles.options}>
              <h3>Options</h3>
              <ul>
                {plan.options.map((option) => (
                  <li key={`${option.kind}-${option.description}`}>
                    <strong>{option.kind.replaceAll("_", " ")}</strong> {option.description}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <table className={styles.table}>
            <thead>
              <tr>
                <th>Study day</th>
                <th>Reviews</th>
                <th>Minutes</th>
              </tr>
            </thead>
            <tbody>
              {plan.days.map((day) => (
                <tr key={day.study_day}>
                  <td>{day.study_day}</td>
                  <td>{day.review_count}</td>
                  <td>{day.estimated_minutes.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </section>
  );
}

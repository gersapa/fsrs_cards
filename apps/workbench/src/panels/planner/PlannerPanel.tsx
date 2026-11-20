import type { DeckOut, PlanOut, SettingsOut } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./PlannerPanel.module.css";
import {
  blackoutMax,
  buildWindowSelector,
  MAX_WINDOW_DAYS,
  parseDays,
  validateBlackout,
  type WindowSelector,
} from "./window";

function localInput(value: Date): string {
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(
    value.getDate(),
  )}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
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

type WindowStatus = "initializing" | "stale" | "loading" | "ready" | "error";

interface WindowRequest {
  targetLocal: string;
  start_day?: string;
  available_days?: number;
}

export function PlannerPanel({ instance }: PanelProps) {
  const { client } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [settings, setSettings] = useState<SettingsOut | null>(null);
  const [selectedDecks, setSelectedDecks] = useState<string[]>([]);
  const [targetLocal, setTargetLocal] = useState(localInput(defaultTarget()));
  const [timezone, setTimezone] = useState("UTC");
  const [label, setLabel] = useState("Exam");
  const [startDay, setStartDay] = useState("");
  const [availableDays, setAvailableDays] = useState("");
  const [retention, setRetention] = useState(0.9);
  const [minutesPerDay, setMinutesPerDay] = useState(60);
  const [maxPerDay, setMaxPerDay] = useState("");
  const [includeNew, setIncludeNew] = useState(true);
  const [sessionTime, setSessionTime] = useState("09:00");
  const [allowSecondPass, setAllowSecondPass] = useState(true);
  const [blackoutBeforeDays, setBlackoutBeforeDays] = useState(0);
  const [targetDay, setTargetDay] = useState<string | null>(null);
  const [windowStatus, setWindowStatus] =
    useState<WindowStatus>("initializing");
  const [windowError, setWindowError] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const lastEditedRef = useRef<WindowSelector>("start");
  const userEditedRef = useRef(false);
  const targetLocalRef = useRef(targetLocal);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewGenerationRef = useRef(0);
  const initialPreviewStartedRef = useRef(false);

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

  useEffect(() => {
    if (!settings || initialPreviewStartedRef.current) {
      return;
    }
    initialPreviewStartedRef.current = true;
    // Do not let a late settings load clobber a selector the user has already
    // typed; their own edit scheduled the preview request.
    if (userEditedRef.current) {
      return;
    }
    const generation = invalidatePreview();
    scheduleWindow({ targetLocal: targetLocalRef.current }, generation, 0);
    // The initial request deliberately sends no selector; the backend derives
    // both fields from the settings calendar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useEffect(() => {
    return () => {
      if (previewTimerRef.current !== null) {
        clearTimeout(previewTimerRef.current);
      }
      previewGenerationRef.current += 1;
    };
  }, []);

  function invalidatePreview(): number {
    const generation = ++previewGenerationRef.current;
    if (previewTimerRef.current !== null) {
      clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setWindowStatus("stale");
    return generation;
  }

  function scheduleWindow(
    request: WindowRequest,
    generation: number,
    delay = 250,
  ) {
    previewTimerRef.current = setTimeout(() => {
      previewTimerRef.current = null;
      void resolveWindowPreview(generation, request);
    }, delay);
  }

  async function resolveWindowPreview(
    generation: number,
    request: WindowRequest,
  ) {
    if (generation !== previewGenerationRef.current) {
      return;
    }
    const target = new Date(request.targetLocal);
    if (Number.isNaN(target.getTime())) {
      setWindowStatus("error");
      setWindowError("Enter a valid target date and time.");
      return;
    }
    setWindowStatus("loading");
    setWindowError(null);
    try {
      const result = await client.resolvePlanWindow({
        target_at: target.toISOString(),
        include_target_day: false,
        start_day: request.start_day ?? null,
        available_days: request.available_days ?? null,
      });
      if (generation !== previewGenerationRef.current) {
        return;
      }
      setStartDay(result.start_day);
      setAvailableDays(String(result.available_days));
      setTargetDay(result.target_day);
      setWindowStatus("ready");
    } catch (caught) {
      if (generation !== previewGenerationRef.current) {
        return;
      }
      setWindowStatus("error");
      setWindowError(
        caught instanceof Error ? caught.message : "Could not resolve the plan window.",
      );
    }
  }

  function changeStartDay(value: string) {
    setStartDay(value);
    lastEditedRef.current = "start";
    userEditedRef.current = true;
    const generation = invalidatePreview();
    if (value !== "") {
      scheduleWindow(
        { targetLocal: targetLocalRef.current, start_day: value },
        generation,
      );
    }
  }

  function changeAvailableDays(value: string) {
    setAvailableDays(value);
    lastEditedRef.current = "days";
    userEditedRef.current = true;
    const generation = invalidatePreview();
    const days = parseDays(value);
    if (days !== null) {
      scheduleWindow(
        { targetLocal: targetLocalRef.current, available_days: days },
        generation,
      );
    }
  }

  function changeTargetLocal(value: string) {
    targetLocalRef.current = value;
    setTargetLocal(value);
    userEditedRef.current = true;
    const generation = invalidatePreview();
    const days = parseDays(availableDays);
    if (lastEditedRef.current === "days" && days !== null) {
      scheduleWindow({ targetLocal: value, available_days: days }, generation);
      return;
    }
    if (startDay !== "") {
      scheduleWindow({ targetLocal: value, start_day: startDay }, generation);
      return;
    }
    if (days !== null) {
      scheduleWindow({ targetLocal: value, available_days: days }, generation);
    }
  }

  async function createPlan() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const target = new Date(targetLocalRef.current);
      if (Number.isNaN(target.getTime())) {
        throw new Error("Enter a valid target date and time.");
      }
      if (windowStatus !== "ready") {
        throw new Error("Wait for the plan window to finish calculating.");
      }
      const days = parseDays(availableDays);
      if (days === null) {
        throw new Error("Set a start date or days available.");
      }
      if (days < 1) {
        throw new Error("Start date must be before the exam study day.");
      }
      const blackoutError = validateBlackout(blackoutBeforeDays, days);
      if (blackoutError !== null) {
        throw new Error(blackoutError);
      }
      const selector = buildWindowSelector(
        lastEditedRef.current,
        startDay,
        days,
      );
      const created = await client.createPlan({
        target_at: target.toISOString(),
        target_timezone: timezone,
        label: label || null,
        start_day: selector.start_day,
        available_days: selector.available_days,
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
        <div className={styles.headerActions}>
          {settings ? (
            <span className={styles.hint}>Study timezone {settings.timezone}</span>
          ) : null}
          <HelpButton
            topic="planner"
            subject="Exam planner"
            hint="Build a read-only exam plan, choose its scope and capacity, and replan when the plan goes stale."
          />
        </div>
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
              onChange={(event) => changeTargetLocal(event.target.value)}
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
            Start date
            <input
              type="date"
              value={startDay}
              onChange={(event) => changeStartDay(event.target.value)}
            />
          </label>
          <label>
            Days available
            <input
              type="number"
              min={0}
              max={MAX_WINDOW_DAYS}
              step={1}
              placeholder="or pick a date"
              value={availableDays}
              onChange={(event) => changeAvailableDays(event.target.value)}
            />
          </label>
        </div>
        <p className={styles.hint}>
          Pick a start date or enter days available; the other field updates. The window
          runs from the start date through the day before the exam study day and includes
          blackout days.
        </p>
        {windowStatus === "stale" || windowStatus === "loading" ? (
          <p className={styles.hint}>Calculating window…</p>
        ) : null}
        {targetDay ? (
          <p className={styles.hint}>
            Exam study day: {targetDay} ({settings?.timezone ?? timezone})
          </p>
        ) : null}
        {windowError ? (
          <p className={styles.fieldError} role="alert">
            {windowError}
          </p>
        ) : null}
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
              max={blackoutMax(parseDays(availableDays)) ?? MAX_WINDOW_DAYS}
              step={1}
              placeholder="0"
              value={blackoutBeforeDays}
              onChange={(event) => setBlackoutBeforeDays(Number(event.target.value))}
            />
          </label>
        </div>
        <p className={styles.hint}>
          Blackout days are the last days before the exam with no study; they must be
          fewer than days available.
        </p>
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
        <button
          className={styles.primary}
          type="button"
          onClick={() => void createPlan()}
          disabled={busy || windowStatus !== "ready"}
        >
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

import {
  FsrsCardsApiError,
  type RevisionSimulationDefaultsOut,
  type RevisionSimulationJobOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ChartLegend, LineChart, type LineSeries } from "../../charts/charts";
import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import { StageProgress } from "../../shell/progress/StagedProgress";
import type { ProgressSample } from "../../shell/progress/stageProgress";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import {
  buildRequest,
  CARD_STRATEGIES,
  candidateLabel,
  clearStoredForm,
  dateTime,
  defaultForm,
  defaultSettings,
  downloadJson,
  formatNumber,
  formatPercent,
  formatShare,
  formFromConfig,
  isReverseResult,
  jobResult,
  loadStoredForms,
  loadStoredJob,
  loadStoredResult,
  parseResultImport,
  parseSettingsImport,
  preRevisionSummary,
  recallChangePoints,
  redistributeTiers,
  saveStoredForm,
  saveStoredJob,
  saveStoredResult,
  settingsExport,
  signedChange,
  STRATEGY_LABELS,
  TIER_NAMES,
  type CardComparison,
  type Forecast,
  type ForwardResult,
  type ReversePoint,
  type ReverseResult,
  type SimulatorForm,
  type SimulatorResult,
  type SimulatorSource,
  type SimulatorTab,
  type StoredForms,
} from "./revisionSimulatorModel";
import { buildSimulatorProgressView, simulatorSamples } from "./simulatorProgress";
import styles from "./RevisionSimulatorPanel.module.css";

const FORWARD_STRATEGIES = ["no_reviews", "regular_fsrs", "fsrs_plus_optimized", "fully_optimized"];

function errorText(caught: unknown): string {
  if (caught instanceof FsrsCardsApiError || caught instanceof Error) {
    return caught.message;
  }
  return "The simulation request failed.";
}

function sourceForm(
  defaults: RevisionSimulationDefaultsOut,
  source: SimulatorSource,
  stored: StoredForms,
): SimulatorForm {
  if (defaults.saved?.[source]?.applied) {
    return defaultForm(defaults, source);
  }
  const storedForm = stored[source];
  if (storedForm) {
    // Normalize old drafts, including the retired nested pre-revision field.
    return formFromConfig(
      storedForm as unknown as Record<string, unknown>,
      source,
      storedForm.workers,
    );
  }
  return formFromConfig(
    source === "profile" && defaults.profile_available
      ? (defaults.profile as Record<string, unknown>)
      : (defaults.synthetic as Record<string, unknown>),
    source,
    defaults.default_scoring_workers as 1 | 4 | 8,
  );
}

function Section({
  title,
  open,
  children,
}: {
  title: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className={styles.section} open={open}>
      <summary>{title}</summary>
      <div className={styles.grid}>{children}</div>
    </details>
  );
}

function numericDefault(value: number | "immediate"): number {
  return typeof value === "number" ? value : 0;
}

type NumberFieldProps =
  | {
      label: string;
      value: number;
      fallback: number;
      allowBlank?: false;
      onChange: (value: number) => void;
      min?: number;
      max?: number;
      step?: number | "any";
      disabled?: boolean;
      placeholder?: string;
    }
  | {
      label: string;
      value: number | null;
      allowBlank: true;
      fallback?: never;
      onChange: (value: number | null) => void;
      min?: number;
      max?: number;
      step?: number | "any";
      disabled?: boolean;
      placeholder?: string;
    };

function NumberField(props: NumberFieldProps) {
  const { label, min, max, step, disabled, placeholder } = props;
  return (
    <label>
      <span>{label}</span>
      {props.allowBlank ? (
        <NumberInput
          value={props.value}
          allowBlank
          onChange={props.onChange}
          min={min}
          max={max}
          step={step ?? 1}
          disabled={disabled}
          placeholder={placeholder}
        />
      ) : (
        <NumberInput
          value={props.value}
          fallback={props.fallback}
          onChange={props.onChange}
          min={min}
          max={max}
          step={step ?? 1}
          disabled={disabled}
          placeholder={placeholder}
        />
      )}
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
  type = "text",
  disabled,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "datetime-local" | "date";
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <label>
      <span>{label}</span>
      <input
        type={type}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<[string, string]>;
  disabled?: boolean;
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function CheckField({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className={styles.stat}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function cohortText(cohort: Forecast["tiers"][number]["existing"]): string {
  if (!cohort.cards) {
    return cohort.status === "no_new_cards_started" ? "No starts" : "No existing cards";
  }
  if (cohort.target_cards === null) {
    return "No target set";
  }
  if (cohort.status === "met") {
    return `Target ${formatNumber(cohort.target_cards)} · met`;
  }
  if (cohort.shortfall_cards && cohort.shortfall_cards > 0) {
    return `Target ${formatNumber(cohort.target_cards)} · ${formatNumber(
      cohort.shortfall_cards,
    )} short`;
  }
  return `Target ${formatNumber(cohort.target_cards)} · some runs had no starts`;
}

function CohortCell({
  cohort,
  required,
}: {
  cohort: Forecast["tiers"][number]["existing"];
  required?: boolean;
}) {
  return (
    <span>
      <strong>
        {cohort.cards
          ? `${formatNumber(cohort.expected_recalls)} of ${formatNumber(cohort.cards)}`
          : "—"}
      </strong>
      {cohort.cards ? ` (${formatPercent(cohort.expected_recalls / cohort.cards)})` : ""}
      <span
        className={`${styles.sub} ${
          cohort.status === "met" ? styles.positive : styles.negative
        }`}
      >
        {cohortText(cohort)}
        {required ? " · Required" : ""}
      </span>
    </span>
  );
}

export function RevisionSimulatorPanel({ instance }: PanelProps) {
  const { client } = useServices();
  const [defaults, setDefaults] = useState<RevisionSimulationDefaultsOut | null>(null);
  const [source, setSource] = useState<SimulatorSource>("synthetic");
  const [tab, setTab] = useState<SimulatorTab>("forward");
  const [form, setForm] = useState<SimulatorForm | null>(null);
  const [status, setStatus] = useState("Loading the simulator defaults…");
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [progress, setProgress] = useState<RevisionSimulationJobOut | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [result, setResult] = useState<SimulatorResult | null>(null);
  const [attendance, setAttendance] = useState(0);
  const [strategy, setStrategy] = useState("fully_optimized");
  const [reversePoint, setReversePoint] = useState(0);
  const [reverseAttendance, setReverseAttendance] = useState(0);
  const [cardTier, setCardTier] = useState(1);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const jobIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const endedAtRef = useRef<number | null>(null);
  const samplesRef = useRef<ProgressSample[]>([]);
  const lastActivityRef = useRef<number | null>(null);
  const lastUpdatedRef = useRef<string | null>(null);

  const loadDefaults = useCallback(async () => {
    try {
      const loaded = await client.getRevisionSimulationDefaults();
      if (!mountedRef.current) {
        return;
      }
      setDefaults(loaded);
      const initialSource = loaded.source;
      setSource(initialSource);
      setForm(sourceForm(loaded, initialSource, loadStoredForms()));
      setStatus(
        loaded.saved_notice ??
          loaded.profile_notice ??
          "Ready. Edit the scenario and run a simulation.",
      );
    } catch (caught) {
      setError(errorText(caught));
      setStatus("The simulator defaults could not be loaded.");
    }
  }, [client]);

  useEffect(() => {
    mountedRef.current = true;
    void loadDefaults();
    const stored = loadStoredResult();
    if (stored) {
      setResult(stored);
    }
    return () => {
      mountedRef.current = false;
      if (pollRef.current !== null) {
        window.clearTimeout(pollRef.current);
      }
    };
  }, [loadDefaults]);

  const applyResult = useCallback((finished: SimulatorResult) => {
    setResult(finished);
    if (isReverseResult(finished)) {
      setTab("backward");
      setReversePoint(0);
      setReverseAttendance(0);
      return;
    }
    setTab("forward");
    setAttendance(0);
    const keys = Object.keys(finished.results);
    setStrategy(keys.includes("fully_optimized") ? "fully_optimized" : (keys[0] ?? "regular_fsrs"));
  }, []);

  const poll = useCallback(
    async (jobId: string, jobSource: SimulatorSource) => {
      jobIdRef.current = jobId;
      try {
        const job = await client.getRevisionSimulation(jobId);
        if (!mountedRef.current) {
          return;
        }
        const now = Date.now();
        if (lastUpdatedRef.current !== job.updated_at) {
          lastUpdatedRef.current = job.updated_at;
          lastActivityRef.current = now;
        }
        samplesRef.current = simulatorSamples(samplesRef.current, job, now);
        setProgress(job);
        if (job.status === "succeeded") {
          endedAtRef.current = now;
          setCancelling(false);
          const finished = jobResult(job);
          if (finished) {
            applyResult(finished);
            saveStoredResult(finished);
            setStatus("Simulation complete.");
          } else {
            setStatus("The simulation finished without a result.");
          }
          setRunning(false);
          saveStoredJob(null);
          return;
        }
        if (job.status === "failed") {
          endedAtRef.current = now;
          setCancelling(false);
          setError(job.error?.message ?? "The simulation failed.");
          setStatus("Simulation failed.");
          setRunning(false);
          saveStoredJob(null);
          return;
        }
        if (job.status === "cancelled") {
          endedAtRef.current = now;
          setCancelling(false);
          setStatus("Simulation cancelled.");
          setRunning(false);
          saveStoredJob(null);
          return;
        }
        setStatus(job.message || job.phase);
        pollRef.current = window.setTimeout(() => {
          void poll(jobId, jobSource);
        }, 1200);
      } catch (caught) {
        if (!mountedRef.current) {
          return;
        }
        setCancelling(false);
        setError(errorText(caught));
        setRunning(false);
        saveStoredJob(null);
      }
    },
    [client],
  );

  const cancelSimulation = useCallback(async () => {
    const jobId = jobIdRef.current;
    if (jobId === null || cancelling) {
      return;
    }
    setCancelling(true);
    if (pollRef.current !== null) {
      window.clearTimeout(pollRef.current);
      pollRef.current = null;
    }
    try {
      const job = await client.cancelRevisionSimulation(jobId);
      if (!mountedRef.current) {
        return;
      }
      endedAtRef.current = Date.now();
      setProgress(job);
      if (job.status === "cancelled") {
        setStatus("Simulation cancelled.");
        setRunning(false);
        saveStoredJob(null);
        setCancelling(false);
        return;
      }
      setCancelling(false);
      void poll(jobId, source);
    } catch (caught) {
      if (!mountedRef.current) {
        return;
      }
      setCancelling(false);
      setError(errorText(caught));
      void poll(jobId, source);
    }
  }, [cancelling, client, poll, source]);

  useEffect(() => {
    const stored = loadStoredJob();
    if (!stored) {
      return;
    }
    setRunning(true);
    setSource(stored.source);
    void poll(stored.jobId, stored.source);
    return () => {
      if (pollRef.current !== null) {
        window.clearTimeout(pollRef.current);
      }
    };
  }, [poll]);

  const update = useCallback(
    <K extends keyof SimulatorForm>(key: K, value: SimulatorForm[K]) => {
      setForm((current) => (current ? { ...current, [key]: value } : current));
      setStatus("Inputs edited. Run the simulation to calculate a new forecast.");
      setError(null);
    },
    [],
  );

  const updateTier = useCallback(
    (index: number, key: keyof SimulatorForm["tiers"][number], value: number | boolean | null) => {
      setForm((current) => {
        if (!current) {
          return current;
        }
        const tiers = current.tiers.map((tier, tierIndex) =>
          tierIndex === index ? { ...tier, [key]: value } : tier,
        ) as SimulatorForm["tiers"];
        return { ...current, tiers };
      });
      setStatus("Inputs edited. Run the simulation to calculate a new forecast.");
    },
    [],
  );

  const updateReverse = useCallback(
    <K extends keyof SimulatorForm["reverse"]>(key: K, value: SimulatorForm["reverse"][K]) => {
      setForm((current) =>
        current ? { ...current, reverse: { ...current.reverse, [key]: value } } : current,
      );
      setStatus("Inputs edited. Run the simulation to calculate a new forecast.");
    },
    [],
  );

  const switchSource = useCallback(
    (next: SimulatorSource) => {
      if (!defaults || !form || next === source) {
        return;
      }
      saveStoredForm(form);
      setSource(next);
      setResult(null);
      setError(null);
      setForm(sourceForm(defaults, next, loadStoredForms()));
      setStatus(
        next === "profile"
          ? defaults.profile_available
            ? "Using the cards and presets from this profile."
            : (defaults.profile_notice ?? "The profile has no usable cards.")
          : "Using the shipped synthetic collection.",
      );
    },
    [defaults, form, source],
  );

  const run = useCallback(async () => {
    if (!form) {
      return;
    }
    setError(null);
    let request;
    try {
      request = buildRequest(form, tab);
    } catch (caught) {
      setError(errorText(caught));
      return;
    }
    saveStoredForm(form);
    setRunning(true);
    setResult(null);
    setProgress(null);
    setCancelling(false);
    startedAtRef.current = Date.now();
    endedAtRef.current = null;
    samplesRef.current = [];
    lastActivityRef.current = Date.now();
    lastUpdatedRef.current = null;
    jobIdRef.current = null;
    setStatus("Submitting the scenario…");
    try {
      const accepted = await client.createRevisionSimulation({
        source,
        request,
        workers: form.workers,
      });
      saveStoredJob({ jobId: accepted.job_id, source });
      jobIdRef.current = accepted.job_id;
      lastActivityRef.current = Date.now();
      void poll(accepted.job_id, source);
    } catch (caught) {
      setError(errorText(caught));
      setRunning(false);
      setStatus("The simulation could not be started.");
    }
  }, [client, form, poll, source, tab]);

  const reset = useCallback(() => {
    if (!defaults) {
      return;
    }
    clearStoredForm(source);
    setForm(defaultForm(defaults, source));
    setResult(null);
    setError(null);
    setStatus(
      defaults.saved?.[source]?.applied
        ? "Reset to your saved default for this data source."
        : "Reset to the shipped defaults for this data source.",
    );
  }, [defaults, source]);

  const saveDefault = useCallback(async () => {
    if (!form) {
      return;
    }
    setError(null);
    let request;
    try {
      request = defaultSettings(form);
    } catch (caught) {
      setError(errorText(caught));
      return;
    }
    setSavingDefault(true);
    try {
      const updated = await client.saveRevisionSimulationDefault(source, {
        request,
      });
      setDefaults(updated);
      clearStoredForm(source);
      setStatus(
        updated.saved_notice ??
          "Saved as default. These settings will load the next time you open the simulator.",
      );
    } catch (caught) {
      setError(errorText(caught));
      setStatus("The default could not be saved.");
    } finally {
      setSavingDefault(false);
    }
  }, [client, form, source]);

  const clearDefault = useCallback(async () => {
    setError(null);
    setSavingDefault(true);
    try {
      const updated = await client.clearRevisionSimulationDefault(source);
      setDefaults(updated);
      clearStoredForm(source);
      setForm(defaultForm(updated, source));
      setResult(null);
      setStatus(
        updated.saved_notice ??
          "Cleared your saved default. The shipped or profile-derived defaults are used again.",
      );
    } catch (caught) {
      setError(errorText(caught));
      setStatus("The saved default could not be cleared.");
    } finally {
      setSavingDefault(false);
    }
  }, [client, source]);

  const importSettings = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }
      try {
        const parsed = parseSettingsImport(await file.text());
        setForm(formFromConfig(parsed, source, form?.workers ?? 8));
        setStatus("Imported settings.");
      } catch (caught) {
        setError(errorText(caught));
      }
    };
    input.click();
  }, [form?.workers, source]);

  const importResults = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }
      try {
        const parsed = parseResultImport(await file.text());
        applyResult(parsed);
        setStatus("Imported completed simulation.");
      } catch (caught) {
        setError(errorText(caught));
      }
    };
    input.click();
  }, [applyResult]);

  const profileSummary = defaults?.profile_summary;
  const profileMode = source === "profile" && (defaults?.profile_available ?? false);
  const forward = result && !isReverseResult(result) ? result : null;
  const reverse = result && isReverseResult(result) ? result : null;

  const attendanceOptions = useMemo(() => {
    const first = forward ? Object.values(forward.results)[0] : null;
    return (first?.forecasts ?? []).map((forecast, index) => ({
      index,
      label:
        forecast.pattern === "full"
          ? "Full attendance"
          : `${forecast.extra_misses} missed · ${forecast.pattern}`,
    }));
  }, [forward]);

  const forecast = forward
    ? forward.results[strategy]?.forecasts[attendance] ??
      Object.values(forward.results)[0]?.forecasts[attendance]
    : null;

  if (!form || !defaults) {
    return (
      <section className={styles.panel} aria-label={instance.title} data-testid="revision-simulator-panel">
        <div className={styles.frame}>
          <p className={styles.status} role="status">
            {status}
          </p>
          {error ? <p className={styles.error}>{error}</p> : null}
        </div>
      </section>
    );
  }

  const base = defaultForm(defaults, source);
  const reversePoints = reverse ? reverse.searches.flatMap((search) => search.points) : [];
  const selectedPoint = reversePoints[reversePoint] ?? null;
  const selectedForecast = selectedPoint?.forecasts[reverseAttendance] ?? null;

  return (
    <section
      className={styles.panel}
      data-testid="revision-simulator-panel"
      aria-label={instance.title}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>FSRS · Exam planning</p>
            <h1 className={styles.title}>Revision simulator</h1>
            <p className={styles.description}>
              Build a synthetic collection or simulate this profile, then estimate recall
              on exam day. Every run is read-only.
            </p>
          </div>
          <div className={styles.headerActions}>
            <div className={styles.sourceSwitch} role="group" aria-label="Data source">
              <button
                type="button"
                aria-pressed={source === "profile"}
                onClick={() => switchSource("profile")}
              >
                My profile
              </button>
              <button
                type="button"
                aria-pressed={source === "synthetic"}
                onClick={() => switchSource("synthetic")}
              >
                Simulator defaults
              </button>
            </div>
            <HelpButton
              topic="revision-simulator"
              subject="Revision Simulator"
              hint="Forward and backward revision planning against an exam date."
            />
          </div>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Planning mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "forward"}
            onClick={() => setTab("forward")}
          >
            Forward Planning
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "backward"}
            onClick={() => setTab("backward")}
          >
            Backward Planning
          </button>
        </div>

        <div className={styles.columns}>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void run();
            }}
          >
            <h2>Scenario</h2>
            {source === "synthetic" ? (
              <>
                <NumberField
                  label="Total collection cards (studied + unseen)"
                  value={form.collection_size}
                  fallback={base.collection_size}
                  min={1}
                  max={200000}
                  onChange={(size) => {
                    setForm((current) =>
                      current
                        ? redistributeTiers(
                            { ...current, collection_size: size },
                            defaults.settings.default_unseen_percent as number,
                          )
                        : current,
                    );
                  }}
                />
                <small className={styles.hint}>
                  Changing this total resets the tier counts to the default 1:3:4 split with{" "}
                  {String(defaults.settings.default_unseen_percent)}% unseen.
                </small>
              </>
            ) : (
              <div className={styles.notice}>
                {profileMode ? (
                  <>
                    <strong>{formatNumber(Number(profileSummary?.card_count ?? 0))} cards</strong> in this
                    profile · {String(profileSummary?.time_zone ?? form.zone)} · study day starts at{" "}
                    {String(profileSummary?.day_start_hour ?? 4)}:00.
                    Collection counts and tier statistics come from the library and are read-only.
                  </>
                ) : (
                  defaults.profile_notice ?? "The profile has no usable cards."
                )}
              </div>
            )}
            <p className={styles.total}>
              {formatNumber(form.tiers.reduce((sum, tier) => sum + tier.size + tier.unseen_count, 0))}{" "}
              cards in the scenario
            </p>

            <Section title="Exam and workload" open>
              <TextField
                label="Exam date and time"
                type="datetime-local"
                value={form.exam}
                onChange={(value) => update("exam", value)}
              />
              <SelectField
                label="Time zone"
                value={form.zone}
                onChange={(value) => update("zone", value)}
                options={[
                  ["America/Denver", "Mountain"],
                  ["America/Los_Angeles", "Pacific"],
                  ["America/Chicago", "Central"],
                  ["America/New_York", "Eastern"],
                  ["America/Lima", "Lima"],
                  ["UTC", "UTC"],
                ]}
              />
              <NumberField
                label="Revision days"
                value={form.days}
                fallback={base.days}
                min={1}
                max={365}
                onChange={(value) => update("days", value)}
              />
              <NumberField
                label="Attempts per day (blank = no cap)"
                value={form.cap}
                allowBlank
                min={0}
                onChange={(value) => update("cap", value)}
              />
              <NumberField
                label="Total attempt cap · 0 = none"
                value={form.total}
                fallback={base.total}
                min={0}
                onChange={(value) => update("total", value)}
              />
              <NumberField
                label="Minutes per day · 0 = none"
                value={form.minutes}
                fallback={base.minutes}
                min={0}
                onChange={(value) => update("minutes", value)}
              />
              <NumberField
                label="Seconds per rating"
                value={form.duration}
                fallback={base.duration}
                min={1}
                max={300}
                onChange={(value) => update("duration", value)}
              />
              <NumberField
                label="Final blackout days"
                value={form.blackout}
                fallback={base.blackout}
                min={0}
                max={form.days}
                onChange={(value) => update("blackout", value)}
              />
              <CheckField
                label="Skip Sundays"
                checked={form.sunday}
                onChange={(value) => update("sunday", value)}
              />
              <TextField
                label="Extra blackout dates (YYYY-MM-DD)"
                value={form.dates}
                onChange={(value) => update("dates", value)}
              />
              <TextField
                label="Date caps (YYYY-MM-DD=400)"
                value={form.overrides}
                onChange={(value) => update("overrides", value)}
              />
            </Section>

            <Section title="Planner and new cards">
              <SelectField
                label="Protection mode"
                value={form.mode}
                onChange={(value) => update("mode", value as SimulatorForm["mode"])}
                options={[
                  ["protect_a", "Protect A · weight B/C"],
                  ["protect_ab", "Protect A + B · least work"],
                  ["protect_ab_maximize_c", "Protect A + B · maximize C"],
                ]}
              />
              {form.tiers[0]?.size === 0 ||
              (form.mode !== "protect_a" && form.tiers[1]?.size === 0) ? (
                <p className={styles.hint}>
                  A tier with no cards already in study has nothing to protect, so the
                  planner skips its protection instead of failing.
                </p>
              ) : null}
              <SelectField
                label="New-card intake"
                value={form.admit}
                onChange={(value) => update("admit", value as SimulatorForm["admit"])}
                options={[
                  ["none", "No new cards"],
                  ["capped", "Set a daily limit"],
                  ["optimizer_decides", "Planner decides"],
                ]}
              />
              {form.admit === "capped" ? (
                <NumberField
                  label="Daily new-card limit"
                  value={form.new_cap}
                  fallback={base.new_cap}
                  min={0}
                  onChange={(value) => update("new_cap", value)}
                />
              ) : null}
              <NumberField
                label="New cards per day for regular FSRS"
                value={form.regular_new}
                fallback={base.regular_new}
                min={0}
                onChange={(value) => update("regular_new", value)}
              />
              <SelectField
                label="Study before revision starts"
                value={form.pre_revision}
                disabled={tab === "backward" && form.reverse.goal === "catch_up"}
                onChange={(value) =>
                  update("pre_revision", value as SimulatorForm["pre_revision"])
                }
                options={[
                  ["no_study", "No study"],
                  ["regular_fsrs", "Regular FSRS at scenario daily cap"],
                ]}
              />
              <p className={styles.hint}>
                Regular study uses the daily attempt cap above. Synthetic Forward starts
                at the revision window; Backward catch-up always replays regular FSRS.
              </p>
              <SelectField
                label="Protection timing"
                value={form.protection_timing}
                onChange={(value) =>
                  update("protection_timing", value as SimulatorForm["protection_timing"])
                }
                options={[
                  ["day_one", "Protect from day 1"],
                  ["planner", "Let the planner decide"],
                ]}
              />
              {form.protection_timing === "planner" ? (
                <SelectField
                  label="Protection timing search"
                  value={form.timing_search}
                  onChange={(value) =>
                    update("timing_search", value as SimulatorForm["timing_search"])
                  }
                  options={[
                    ["soo", "SOO (coarse to fine)"],
                    ["full_scan", "Full Scan"],
                  ]}
                />
              ) : (
                <NumberField
                  label="Protection quota (%)"
                  value={form.reserve}
                  fallback={base.reserve}
                  min={0}
                  max={100}
                  onChange={(value) => update("reserve", value)}
                />
              )}
              {tab === "forward"
                ? FORWARD_STRATEGIES.map((key) => (
                    <CheckField
                      key={key}
                      label={STRATEGY_LABELS[key] ?? key}
                      checked={form.strategies.includes(key)}
                      onChange={(checked) =>
                        update(
                          "strategies",
                          checked
                            ? [...form.strategies, key]
                            : form.strategies.filter((item) => item !== key),
                        )
                      }
                    />
                  ))
                : null}
              <SelectField
                label="Follow-up scoring depth"
                value={String(form.follow_up_depth)}
                disabled={
                  tab === "forward" &&
                  !form.strategies.some(
                    (key) => key === "fsrs_plus_optimized" || key === "fully_optimized",
                  )
                }
                onChange={(value) =>
                  update("follow_up_depth", Number(value) as SimulatorForm["follow_up_depth"])
                }
                options={[
                  ["0", "Off (assume Good)"],
                  ["1", "1 follow-up level"],
                  ["2", "2 follow-up levels"],
                ]}
              />
              <p className={styles.hint}>
                Follow-up grades are branched instead of assuming Good; more accurate but
                slower. Used by the optimized strategies.
              </p>
            </Section>

            <Section title="Absences and simulation">
              <SelectField
                label="Missed-day allowance"
                value={form.missed_mode}
                onChange={(value) => update("missed_mode", value as SimulatorForm["missed_mode"])}
                options={[
                  ["days", "Number of days"],
                  ["percent", "Percentage of eligible days"],
                ]}
              />
              {form.missed_mode === "days" ? (
                <NumberField
                  label="Extra missed study days"
                  value={form.missed}
                  fallback={base.missed}
                  min={0}
                  max={90}
                  onChange={(value) => update("missed", value)}
                />
              ) : (
                <NumberField
                  label="Extra missed study days (%)"
                  value={form.missed_percent}
                  fallback={base.missed_percent}
                  min={0}
                  max={100}
                  onChange={(value) => update("missed_percent", value)}
                />
              )}
              <SelectField
                label="Absence pattern"
                value={form.pattern}
                onChange={(value) => update("pattern", value as SimulatorForm["pattern"])}
                options={[
                  ["both", "Scattered and final"],
                  ["scattered", "Scattered"],
                  ["final", "Final"],
                ]}
              />
              <NumberField
                label="Paired simulations per case"
                value={form.rollouts}
                fallback={base.rollouts}
                min={1}
                max={20}
                onChange={(value) => update("rollouts", value)}
              />
              <NumberField
                label="Joint pass threshold (%)"
                value={form.required_success}
                fallback={base.required_success}
                min={1}
                max={100}
                onChange={(value) => update("required_success", value)}
              />
              <SelectField
                label="Adaptive scoring workers"
                value={String(form.workers)}
                onChange={(value) => update("workers", Number(value) as 1 | 4 | 8)}
                options={[
                  ["8", "8 processes"],
                  ["4", "4 processes"],
                  ["1", "1 process"],
                ]}
              />
              <NumberField
                label="Random seed"
                value={form.seed}
                fallback={base.seed}
                min={0}
                onChange={(value) => update("seed", value)}
              />
            </Section>

            <Section title="Relearning reassessment (experimental)">
              <NumberField
                label="Vital attempts before reassessment (0 = off)"
                value={
                  form.vital_relearning_after === "immediate"
                    ? 0
                    : form.vital_relearning_after
                }
                fallback={numericDefault(base.vital_relearning_after)}
                min={0}
                onChange={(value) => update("vital_relearning_after", value)}
              />
              <NumberField
                label="High-Yield attempts before reassessment (0 = off)"
                value={
                  form.high_yield_relearning_after === "immediate"
                    ? 0
                    : form.high_yield_relearning_after
                }
                fallback={numericDefault(base.high_yield_relearning_after)}
                min={0}
                onChange={(value) => update("high_yield_relearning_after", value)}
              />
              <NumberField
                label="Testable attempts before reassessment (0 = off)"
                value={
                  form.testable_relearning_after === "immediate"
                    ? 0
                    : form.testable_relearning_after
                }
                fallback={numericDefault(base.testable_relearning_after)}
                min={0}
                disabled={form.mode === "protect_ab"}
                onChange={(value) => update("testable_relearning_after", value)}
              />
              <p className={styles.hint}>
                Reassessment applies to fully optimized plans. Vital and High-Yield
                work in every protection mode; Testable works in Protect A and
                Protect A + B · maximize C, not in least-work mode.
              </p>
            </Section>

            <Section title="FSRS and deck assumptions">
              <NumberField
                label="FSRS scheduling target (%)"
                value={form.retention}
                fallback={base.retention}
                min={0}
                max={100}
                step={0.1}
                onChange={(value) => update("retention", value)}
              />
              {tab === "forward" ? (
                <TextField
                  label="No-study projection date and time · optional"
                  type="datetime-local"
                  value={form.recall_at}
                  onChange={(value) => update("recall_at", value)}
                />
              ) : null}
              <SelectField
                label="Grade model"
                value={form.model}
                onChange={(value) => update("model", value as SimulatorForm["model"])}
                options={[
                  ["profile", "Default FSRS profile"],
                  ["good", "Always Good · controlled test"],
                ]}
              />
              <TextField
                label="Learning steps (e.g. 10m,2h)"
                value={form.learning}
                onChange={(value) => update("learning", value)}
              />
              <TextField
                label="Relearning steps (e.g. 10m)"
                value={form.relearning}
                onChange={(value) => update("relearning", value)}
              />
              {source === "synthetic" ? (
                <>
                  <NumberField
                    label="Mock deck 1 relative weight"
                    value={form.branch_one}
                    fallback={base.branch_one}
                    min={0}
                    max={100}
                    onChange={(value) => update("branch_one", value)}
                  />
                  <NumberField
                    label="Mock deck 2 relative weight"
                    value={form.branch_two}
                    fallback={base.branch_two}
                    min={0}
                    max={100}
                    onChange={(value) => update("branch_two", value)}
                  />
                </>
              ) : (
                <p className={styles.hint}>
                  Deck factors come from each deck&apos;s branch importance. Retention follows
                  card → deck → preset.
                </p>
              )}
            </Section>

            {form.tiers.map((tier, index) => (
              <Section key={TIER_NAMES[index]} title={`Tier ${"ABC"[index]} · collection assumptions`}>
                <NumberField
                  label="Already in study (cards)"
                  value={tier.size}
                  fallback={base.tiers[index]?.size ?? 0}
                  min={0}
                  max={200000}
                  disabled={profileMode}
                  onChange={(value) => updateTier(index, "size", value)}
                />
                <NumberField
                  label="Unseen at start (cards)"
                  value={tier.unseen_count}
                  fallback={base.tiers[index]?.unseen_count ?? 0}
                  min={0}
                  max={200000}
                  disabled={profileMode}
                  onChange={(value) => updateTier(index, "unseen_count", value)}
                />
                <NumberField
                  label="Recall target (%)"
                  value={tier.floor}
                  allowBlank
                  min={0}
                  max={100}
                  onChange={(value) => updateTier(index, "floor", value)}
                />
                {index === 2 ? (
                  <p className={styles.hint}>
                    Protect A and Protect A + B · maximize C protect Tier C when it
                    has cards already in study and this target. Protect A + B ·
                    least work ignores the target.
                  </p>
                ) : null}
                <NumberField
                  label="Importance weight"
                  value={tier.weight}
                  fallback={base.tiers[index]?.weight ?? 1}
                  min={0.000001}
                  step="any"
                  onChange={(value) => updateTier(index, "weight", value)}
                />
                <NumberField
                  label="Typical stability (days)"
                  value={tier.stability}
                  fallback={base.tiers[index]?.stability ?? 100}
                  min={0}
                  step={0.1}
                  disabled={profileMode}
                  onChange={(value) => updateTier(index, "stability", value)}
                />
                <NumberField
                  label="Typical difficulty"
                  value={tier.difficulty}
                  fallback={base.tiers[index]?.difficulty ?? 5}
                  min={1}
                  max={10}
                  step={0.1}
                  disabled={profileMode}
                  onChange={(value) => updateTier(index, "difficulty", value)}
                />
                <NumberField
                  label="Required recalls from new cards"
                  value={tier.new_goal}
                  fallback={base.tiers[index]?.new_goal ?? 0}
                  min={0}
                  onChange={(value) => updateTier(index, "new_goal", value)}
                />
                <NumberField
                  label="Required recalls across full tier"
                  value={tier.coverage}
                  fallback={base.tiers[index]?.coverage ?? 0}
                  min={0}
                  onChange={(value) => updateTier(index, "coverage", value)}
                />
                <CheckField
                  label="Allow new card starts in this tier"
                  checked={tier.extra}
                  onChange={(value) => updateTier(index, "extra", value)}
                />
              </Section>
            ))}

            {tab === "backward" ? (
              <Section title="Backward search" open>
                <SelectField
                  label="Planning goal"
                  value={form.reverse.goal}
                  onChange={(value) =>
                    updateReverse("goal", value as SimulatorForm["reverse"]["goal"])
                  }
                  options={[
                    ["workload", "Lowest daily cap"],
                    ["start", "Latest revision start"],
                    ["catch_up", "Catch-up workload"],
                    ["intake", "Maximum new-card intake"],
                    ["frontier", "Start-date and workload tradeoff"],
                  ]}
                />
                {form.reverse.goal === "workload" || form.reverse.goal === "catch_up" ? (
                  <>
                    <SelectField
                      label="Daily cap search"
                      value={form.reverse.workload_search}
                      onChange={(value) =>
                        updateReverse(
                          "workload_search",
                          value as SimulatorForm["reverse"]["workload_search"],
                        )
                      }
                      options={[
                        ["automatic", "Automatic"],
                        ["manual", "Manual comparison"],
                        ["full_scan", "Full scan"],
                      ]}
                    />
                    {form.reverse.workload_search === "manual" ? (
                      <TextField
                        label="Daily caps to test"
                        value={form.reverse.daily_caps}
                        onChange={(value) => updateReverse("daily_caps", value)}
                      />
                    ) : null}
                    {form.reverse.workload_search === "full_scan" ? (
                      <>
                        <NumberField
                          label="First daily cap"
                          value={form.reverse.workload_min}
                          fallback={base.reverse.workload_min}
                          min={0}
                          onChange={(value) => updateReverse("workload_min", value)}
                        />
                        <NumberField
                          label="Last daily cap"
                          value={form.reverse.workload_max}
                          fallback={base.reverse.workload_max}
                          min={0}
                          onChange={(value) => updateReverse("workload_max", value)}
                        />
                      </>
                    ) : null}
                  </>
                ) : null}
                {form.reverse.goal === "start" ? (
                  <>
                    <SelectField
                      label="Revision start search"
                      value={form.reverse.start_search}
                      onChange={(value) =>
                        updateReverse(
                          "start_search",
                          value as SimulatorForm["reverse"]["start_search"],
                        )
                      }
                      options={[
                        ["automatic", "Automatic"],
                        ["manual", "Manual comparison"],
                        ["full_scan", "Full scan"],
                      ]}
                    />
                    {form.reverse.start_search === "manual" ? (
                      <TextField
                        label="Start days before exam to test"
                        value={form.reverse.days_before_exam}
                        onChange={(value) => updateReverse("days_before_exam", value)}
                      />
                    ) : (
                      <>
                        {form.reverse.start_search === "full_scan" ? (
                          <NumberField
                            label="Latest start (days before exam)"
                            value={form.reverse.start_min}
                            fallback={base.reverse.start_min}
                            min={1}
                            max={365}
                            onChange={(value) => updateReverse("start_min", value)}
                          />
                        ) : null}
                        <NumberField
                          label="Earliest start (days before exam)"
                          value={form.reverse.start_max}
                          fallback={base.reverse.start_max}
                          min={1}
                          max={365}
                          onChange={(value) => updateReverse("start_max", value)}
                        />
                      </>
                    )}
                  </>
                ) : null}
                {form.reverse.goal === "frontier" ? (
                  <>
                    <SelectField
                      label="Tradeoff mode"
                      value={form.reverse.frontier_mode}
                      onChange={(value) =>
                        updateReverse(
                          "frontier_mode",
                          value as SimulatorForm["reverse"]["frontier_mode"],
                        )
                      }
                      options={[
                        ["fixed_start", "Set start date · find daily cap"],
                        ["fixed_cap", "Set daily cap · find latest start"],
                        ["manual", "Manual comparison"],
                      ]}
                    />
                    {form.reverse.frontier_mode === "manual" ? (
                      <>
                        <TextField
                          label="Daily caps to test"
                          value={form.reverse.daily_caps}
                          onChange={(value) => updateReverse("daily_caps", value)}
                        />
                        <TextField
                          label="Start days before exam to test"
                          value={form.reverse.days_before_exam}
                          onChange={(value) => updateReverse("days_before_exam", value)}
                        />
                      </>
                    ) : null}
                    {form.reverse.frontier_mode === "fixed_start" ? (
                      <TextField
                        label="Revision start date"
                        type="date"
                        value={form.reverse.frontier_date}
                        onChange={(value) => updateReverse("frontier_date", value)}
                      />
                    ) : null}
                    {form.reverse.frontier_mode === "fixed_cap" ? (
                      <>
                        <NumberField
                          label="Daily revision cap (attempts)"
                          value={form.reverse.frontier_cap}
                          fallback={base.reverse.frontier_cap}
                          min={0}
                          onChange={(value) => updateReverse("frontier_cap", value)}
                        />
                        <NumberField
                          label="Earliest start (days before exam)"
                          value={form.reverse.start_max}
                          fallback={base.reverse.start_max}
                          min={1}
                          max={365}
                          onChange={(value) => updateReverse("start_max", value)}
                        />
                      </>
                    ) : null}
                  </>
                ) : null}
                {form.reverse.goal === "catch_up" ? (
                  <>
                    <TextField
                      label="Replan as of"
                      type="date"
                      value={form.reverse.as_of}
                      onChange={(value) => updateReverse("as_of", value)}
                    />
                    <TextField
                      label="Missed dates before replan (YYYY-MM-DD)"
                      value={form.reverse.missed_dates}
                      onChange={(value) => updateReverse("missed_dates", value)}
                    />
                  </>
                ) : null}
                {form.reverse.goal === "intake" ? (
                  <>
                    <SelectField
                      label="New-card intake search"
                      value={form.reverse.intake_search}
                      onChange={(value) =>
                        updateReverse(
                          "intake_search",
                          value as SimulatorForm["reverse"]["intake_search"],
                        )
                      }
                      options={[
                        ["automatic", "Automatic"],
                        ["manual", "Manual comparison"],
                        ["full_scan", "Full scan"],
                      ]}
                    />
                    {form.reverse.intake_search === "manual" ? (
                      <TextField
                        label="Daily new-card limits to test"
                        value={form.reverse.new_caps}
                        onChange={(value) => updateReverse("new_caps", value)}
                      />
                    ) : null}
                    {form.reverse.intake_search === "full_scan" ? (
                      <>
                        <NumberField
                          label="First daily new-card limit"
                          value={form.reverse.intake_min}
                          fallback={base.reverse.intake_min}
                          min={0}
                          onChange={(value) => updateReverse("intake_min", value)}
                        />
                        <NumberField
                          label="Last daily new-card limit"
                          value={form.reverse.intake_max}
                          fallback={base.reverse.intake_max}
                          min={0}
                          onChange={(value) => updateReverse("intake_max", value)}
                        />
                      </>
                    ) : null}
                  </>
                ) : null}
                {profileMode ? (
                  <p className={styles.hint}>
                    Profile mode only tests revision starts from today onward and treats
                    catch-up as planned future misses.
                  </p>
                ) : null}
              </Section>
            ) : null}

            <p className={styles.hint}>
              Clearing a number and leaving the field restores its default.
            </p>
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={running}>
                {tab === "forward" ? "Run simulation" : "Run backward search"}
              </button>
              <button
                type="button"
                onClick={saveDefault}
                disabled={running || savingDefault}
              >
                Save as default
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    downloadJson("revision_scenario.json", settingsExport(form, tab));
                  } catch (caught) {
                    setError(errorText(caught));
                  }
                }}
              >
                Export settings
              </button>
              <button type="button" onClick={importSettings}>
                Import settings
              </button>
              <button type="button" onClick={reset}>
                Reset
              </button>
              {defaults?.saved?.[source]?.configured ? (
                <button
                  type="button"
                  onClick={clearDefault}
                  disabled={running || savingDefault}
                >
                  Clear saved default
                </button>
              ) : null}
            </div>
          </form>

          <div className={styles.results}>
            <p
              className={`${styles.status} ${error ? styles.error : ""}`}
              role={progress ? undefined : "status"}
              aria-live={progress ? undefined : "polite"}
            >
              {error ?? status}
            </p>
            {running || progress ? (
              progress ? (
                <StageProgress
                  view={buildSimulatorProgressView({
                    job: progress,
                    now: Date.now(),
                    startedAt: startedAtRef.current,
                    endedAt: endedAtRef.current,
                    samples: samplesRef.current,
                    lastActivityAt: lastActivityRef.current,
                    cancelling,
                  })}
                  cancel={
                    running && progress.status !== "cancelled"
                      ? {
                          label: "Cancel simulation",
                          pendingLabel: "Cancelling…",
                          pending: cancelling,
                          onCancel: () => void cancelSimulation(),
                          testId: "simulator-cancel",
                        }
                      : null
                  }
                  testId="simulator-progress"
                  overallTestId="simulator-overall-progress"
                  stageTestId="simulator-stage-progress"
                />
              ) : (
                <p className={styles.muted}>Starting the worker…</p>
              )
            ) : null}
            <div className={styles.actions}>
              <button type="button" onClick={importResults}>
                Import results
              </button>
              {result ? (
                <button
                  type="button"
                  onClick={() => {
                    setResult(result);
                    setTab(isReverseResult(result) ? "backward" : "forward");
                  }}
                >
                  Show last completed results
                </button>
              ) : null}
              {result ? (
                <button
                  type="button"
                  onClick={() =>
                    downloadJson(
                      isReverseResult(result)
                        ? "revision_search_results.json"
                        : "revision_results.json",
                      result,
                    )
                  }
                >
                  Export results
                </button>
              ) : null}
            </div>

            {tab === "forward" && forward ? (
              <ForwardReport
                result={forward}
                attendance={attendance}
                strategy={strategy}
                attendanceOptions={attendanceOptions}
                onAttendance={setAttendance}
                onStrategy={setStrategy}
                forecast={forecast ?? null}
                cardTier={cardTier}
                onCardTier={setCardTier}
                selectedCardId={selectedCardId}
                onSelectCard={setSelectedCardId}
              />
            ) : null}

            {tab === "backward" && reverse ? (
              <BackwardReport
                result={reverse}
                points={reversePoints}
                point={selectedPoint}
                pointIndex={reversePoint}
                attendance={reverseAttendance}
                forecast={selectedForecast}
                onPoint={(index) => {
                  setReversePoint(index);
                  setReverseAttendance(0);
                }}
                onAttendance={setReverseAttendance}
              />
            ) : null}

            {tab === "forward" && !forward ? (
              <p className={styles.muted}>
                Run a forward simulation to see the exam-day forecast, or import a
                completed result.
              </p>
            ) : null}
            {tab === "backward" && !reverse ? (
              <p className={styles.muted}>
                Choose a backward goal and run a search, or import completed search results.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function ForwardReport({
  result,
  attendance,
  strategy,
  attendanceOptions,
  onAttendance,
  onStrategy,
  forecast,
  cardTier,
  onCardTier,
  selectedCardId,
  onSelectCard,
}: {
  result: ForwardResult;
  attendance: number;
  strategy: string;
  attendanceOptions: Array<{ index: number; label: string }>;
  onAttendance: (index: number) => void;
  onStrategy: (strategy: string) => void;
  forecast: Forecast | null;
  cardTier: number;
  onCardTier: (tier: number) => void;
  selectedCardId: string | null;
  onSelectCard: (id: string | null) => void;
}) {
  const policy = (
    result.results.fully_optimized ?? result.results.fsrs_plus_optimized
  )?.policy;
  const total = (value: Forecast) =>
    value.recalls.reduce((sum, item) => sum + item, 0);
  const optimized = result.results.fully_optimized?.forecasts[attendance];
  const regular = result.results.regular_fsrs?.forecasts[attendance];
  const lift =
    optimized && regular ? total(optimized) - total(regular) : null;
  const allowed = result.config.tiers
    .map((tier, index) => (tier.extra ? "ABC"[index] : null))
    .filter(Boolean)
    .join(", ");
  const policies = ["no_reviews", "regular_fsrs", "fsrs_plus_optimized", "fully_optimized"];
  const forecasts = policies.map((key) => result.results[key]?.forecasts[attendance]);
  const preRevisionNote = preRevisionSummary(result.pre_revision_assumption);

  return (
    <>
      {result.notice ? <p className={styles.notice}>{result.notice}</p> : null}
      <h2>Exam-day forecast</h2>
      <p className={styles.muted}>
        {formatNumber(Number(result.config.collection_size))} cards ·{" "}
        {result.study_days.length} study days · Native FSRS {result.engine} · Seed{" "}
        {result.seed}
        {result.candidates === null
          ? " · Fixed protection policy"
          : ` · ${result.candidates} candidate policies`}{" "}
        · New starts allowed:{" "}
        {result.config.admit === "none" ? "none" : allowed || "none"}
        {result.synthetic ? " · Synthetic collection" : " · Profile collection"}
      </p>
      {policy ? (
        <p className={styles.muted}>
          {result.config.protection_timing === "planner"
            ? result.config.timing_search === "soo"
              ? "Planner-selected protection (SOO)"
              : "Planner-selected protection (Full Scan)"
            : "Day 1 protection"}{" "}
          ·{" "}
          {result.config.mode === "protect_a"
            ? `A: ${policy.protection_start}`
            : policy.protection_start === (policy.b_protection_start ?? policy.protection_start)
              ? `A and B: ${policy.protection_start}`
              : `A: ${policy.protection_start} · B: ${policy.b_protection_start ?? policy.protection_start}`}
        </p>
      ) : null}
      {result.starting_recall ? (
        <div className={styles.notice}>
          <div>
            Starting snapshot modeled at {result.starting_recall.scheduling_target}% FSRS
            target
          </div>
          {preRevisionNote ? (
            <div>{preRevisionNote}</div>
          ) : result.pre_revision ? (
            <div>
              Regular FSRS assumed from today to revision start ·{" "}
              {result.pre_revision.daily_attempt_cap === null
                ? "no daily cap"
                : `${formatNumber(result.pre_revision.daily_attempt_cap)} attempts/day`}{" "}
              · {formatNumber(result.pre_revision.new_cards_per_day)} new/day
            </div>
          ) : null}
          {[
            ["At revision start", result.starting_recall],
            ["With no revision study", result.no_study_projection],
          ].map(([label, row]) =>
            row ? (
              <div key={label as string}>
                {label as string} · {dateTime((row as { at: string }).at)} ·{" "}
                {(row as { expected_recalls: number[]; reviewed_cards: number[] }).expected_recalls
                  .map((value, index) => {
                    const size = (row as { reviewed_cards: number[] }).reviewed_cards[index];
                    return `${"ABC"[index]} ${size ? formatShare(value / size) : "—"}`;
                  })
                  .join(" · ")}
              </div>
            ) : null,
          )}
        </div>
      ) : null}
      {forecast ? (
        <>
          <div className={styles.stats}>
            <Stat value={formatNumber(total(forecast))} label="Expected recalls" />
            <Stat value={formatNumber(forecast.attempts)} label="Attempts used" />
            <Stat
              value={lift === null ? "—" : `${lift > 0 ? "+" : ""}${formatNumber(lift)}`}
              label="Optimized vs regular"
            />
          </div>
          <div className={styles.controls}>
            <label>
              <span>Attendance scenario</span>
              <select value={attendance} onChange={(event) => onAttendance(Number(event.target.value))}>
                {attendanceOptions.map((option) => (
                  <option key={option.index} value={option.index}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Tier detail for</span>
              <select value={strategy} onChange={(event) => onStrategy(event.target.value)}>
                {Object.keys(result.results).map((key) => (
                  <option key={key} value={key}>
                    {STRATEGY_LABELS[key] ?? key}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Expected recalls</th>
                  <th>Attempts</th>
                  <th>Joint goals</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(result.results).map(([key, value]) => {
                  const row = value.forecasts[attendance];
                  if (!row) {
                    return null;
                  }
                  return (
                    <tr key={key}>
                      <td>{STRATEGY_LABELS[key] ?? key}</td>
                      <td>
                        {formatNumber(total(row))}
                        <div className={styles.bar}>
                          <i style={{ width: `${Math.min(100, total(row) / 500)}%` }} />
                        </div>
                      </td>
                      <td>{formatNumber(row.attempts)}</td>
                      <td>
                        {formatNumber(row.joint_success * 100)}% ({row.rollouts} runs)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h3>Existing and new cards by tier</h3>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Already in study</th>
                  <th>Started during revision</th>
                  <th>Untouched</th>
                </tr>
              </thead>
              <tbody>
                {forecast.tiers.map((tier, index) => (
                  <tr key={index}>
                    <td>{"ABC"[index]}</td>
                    <td>
                      <CohortCell cohort={tier.existing} required={tier.existing_protected} />
                    </td>
                    <td>
                      <CohortCell cohort={tier.new} />
                      {tier.new_requirement ? (
                        <span className={styles.sub}>
                          Acquisition {formatNumber(tier.new_requirement.expected_recalls)} /{" "}
                          {formatNumber(tier.new_requirement.target_cards)} ·{" "}
                          {tier.new_requirement.status}
                        </span>
                      ) : null}
                    </td>
                    <td>{formatNumber(tier.untouched_cards)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Expected exam recall for cards already in study</h3>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>In study before revision</th>
                  <th>No study</th>
                  <th>Regular FSRS</th>
                  <th>Mixed</th>
                  <th>Fully optimized</th>
                  <th>FSRS vs no study</th>
                  <th>Mixed vs FSRS</th>
                  <th>Fully optimized vs FSRS</th>
                </tr>
              </thead>
              <tbody>
                {[...TIER_NAMES, "Total"].map((label, index) => {
                  const selected = index === 3 ? forecast.tiers : [forecast.tiers[index]!];
                  const existing = selected.reduce(
                    (sum, tier) => sum + tier.existing.cards,
                    0,
                  );
                  const values = forecasts.map((item) => {
                    if (!item) {
                      return null;
                    }
                    const rows = index === 3 ? item.tiers : [item.tiers[index]!];
                    return rows.reduce(
                      (sum, tier) => sum + tier.existing.expected_recalls,
                      0,
                    );
                  });
                  return (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>{formatNumber(existing)}</td>
                      {values.map((value, valueIndex) => (
                        <td key={valueIndex}>{formatNumber(value)}</td>
                      ))}
                      <td>{signedChange(values[1] ?? null, values[0] ?? null)}</td>
                      <td>{signedChange(values[2] ?? null, values[1] ?? null)}</td>
                      <td>{signedChange(values[3] ?? null, values[1] ?? null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={styles.muted}>
            Changes show expected cards recalled and relative change from the named
            baseline. Mixed uses regular FSRS first, then optimizes remaining attempts.
          </p>
          <h3>Final exam-day outlook · {STRATEGY_LABELS[strategy] ?? strategy}</h3>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>In study before revision</th>
                  <th>New cards started</th>
                  <th>Total studied by exam</th>
                  <th>Expected cards recalled</th>
                  <th>Expected recall</th>
                </tr>
              </thead>
              <tbody>
                {[...TIER_NAMES, "Total"].map((label, index) => {
                  const rows = index === 3 ? forecast.tiers : [forecast.tiers[index]!];
                  const existing = rows.reduce((sum, tier) => sum + tier.existing.cards, 0);
                  const started = rows.reduce((sum, tier) => sum + tier.new.cards, 0);
                  const studied = existing + started;
                  const recalled = rows.reduce(
                    (sum, tier) =>
                      sum + tier.existing.expected_recalls + tier.new.expected_recalls,
                    0,
                  );
                  return (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>{formatNumber(existing)}</td>
                      <td>{formatNumber(started)}</td>
                      <td>{formatNumber(studied)}</td>
                      <td>{formatNumber(recalled)}</td>
                      <td>{studied ? formatShare(recalled / studied) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <CardComparisonSection
        comparison={result.card_comparison}
        tier={cardTier}
        onTier={onCardTier}
        selectedCardId={selectedCardId}
        onSelectCard={onSelectCard}
      />
      {result.effective_inputs ? (
        <details className={styles.section}>
          <summary>Inputs used for this run</summary>
          <pre className={styles.audit}>
            {JSON.stringify(
              { settings: result.config, resolved: result.effective_inputs },
              null,
              2,
            )}
          </pre>
        </details>
      ) : null}
    </>
  );
}

function CardComparisonSection({
  comparison,
  tier,
  onTier,
  selectedCardId,
  onSelectCard,
}: {
  comparison: CardComparison | null;
  tier: number;
  onTier: (tier: number) => void;
  selectedCardId: string | null;
  onSelectCard: (id: string | null) => void;
}) {
  const cards = comparison
    ? comparison.cards.filter((card) => card.tier === tier)
    : [];
  const selected = cards.find((card) => card.id === selectedCardId) ?? null;
  const series: LineSeries[] = selected
    ? CARD_STRATEGIES.map((key) => {
        const trace = selected.strategies[key];
        return {
          label: STRATEGY_LABELS[key] ?? key,
          color: key === "regular_fsrs" ? "var(--chart-blue)" : "var(--chart-green)",
          dashed: key === "fully_optimized",
          points: trace.timeline.points.map(([at, value]) => ({ at, value })),
          attempts: trace.timeline.attempts.map((attempt) => ({
            at: attempt.at,
            value: attempt.after,
          })),
        };
      })
    : [];
  return (
    <details className={styles.section} open>
      <summary>Card Comparison</summary>
      <p className={styles.muted}>
        {comparison
          ? `Full attendance. Recall and workload are means across ${comparison.rollouts} paired rollout${
              comparison.rollouts === 1 ? "" : "s"
            }. Select a card ID to inspect its schedule.`
          : "Run a forward simulation with Regular FSRS and Fully optimized selected to compare individual cards."}
      </p>
      {comparison ? (
        <>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Regular FSRS recall</th>
                  <th>Optimized recall</th>
                  <th>Change</th>
                  <th>
                    Attempts
                    <br />
                    FSRS → optimized
                  </th>
                </tr>
              </thead>
              <tbody>
                {comparison.tiers.map((row, index) => {
                  const regular = row.regular_fsrs;
                  const optimized = row.fully_optimized;
                  const recall = (value: typeof regular) =>
                    value.cards ? value.expected_recalls / value.cards : 0;
                  return (
                    <tr key={index}>
                      <td>{TIER_NAMES[index]}</td>
                      <td>
                        {regular.cards
                          ? `${formatNumber(regular.expected_recalls)} / ${formatNumber(
                              regular.cards,
                            )} (${formatPercent(recall(regular))})`
                          : "—"}
                      </td>
                      <td>
                        {optimized.cards
                          ? `${formatNumber(optimized.expected_recalls)} / ${formatNumber(
                              optimized.cards,
                            )} (${formatPercent(recall(optimized))})`
                          : "—"}
                      </td>
                      <td>
                        {regular.cards
                          ? recallChangePoints(recall(regular), recall(optimized))
                          : "—"}
                      </td>
                      <td>
                        {formatNumber(regular.attempts)} → {formatNumber(optimized.attempts)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={styles.controls}>
            <label>
              <span>Sample tier</span>
              <select value={tier} onChange={(event) => onTier(Number(event.target.value))}>
                {TIER_NAMES.map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className={styles.muted}>
            {cards.length
              ? `${cards.length} of ${formatNumber(
                  comparison.tiers[tier - 1]?.regular_fsrs.cards ?? 0,
                )} previously studied cards · sample seed ${comparison.sample_seed}`
              : "This tier had no cards already in study at revision start."}
          </p>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Card ID</th>
                  <th>Recall at start</th>
                  <th>
                    Regular FSRS
                    <br />
                    at exam
                  </th>
                  <th>
                    Optimized
                    <br />
                    at exam
                  </th>
                  <th>Change</th>
                  <th>
                    Attempts
                    <br />
                    FSRS → optimized
                  </th>
                  <th>
                    Days from last review to exam
                    <br />
                    FSRS → optimized
                  </th>
                </tr>
              </thead>
              <tbody>
                {cards.map((card) => {
                  const regular = card.strategies.regular_fsrs;
                  const optimized = card.strategies.fully_optimized;
                  return (
                    <tr key={card.id}>
                      <td>
                        <button
                          type="button"
                          className={styles.cardId}
                          title={card.id}
                          onClick={() => onSelectCard(card.id)}
                        >
                          {card.id.startsWith("00000000-0000-0000-0000-")
                            ? card.id.slice(24)
                            : card.id}
                        </button>
                      </td>
                      <td>{formatPercent(card.starting_recall)}</td>
                      <td>{formatPercent(regular.recall)}</td>
                      <td>{formatPercent(optimized.recall)}</td>
                      <td>{recallChangePoints(regular.recall, optimized.recall)}</td>
                      <td>
                        {formatNumber(regular.attempts)} → {formatNumber(optimized.attempts)}
                      </td>
                      <td>
                        {formatNumber(regular.days_since_review)} →{" "}
                        {formatNumber(optimized.days_since_review)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {selected ? (
            <div className={styles.cardDetail}>
              <h3>Card {selected.id}</h3>
              <p className={styles.muted}>
                At revision start · Stability {formatNumber(selected.stability_days)} days ·
                Difficulty {formatNumber(selected.difficulty)} / 10 · Original due{" "}
                {dateTime(selected.original_due)}
              </p>
              <p className={styles.muted}>
                Example from paired seed {comparison.example_seed} · Markers show actual
                simulated attempts.
              </p>
              <ChartLegend
                direction="row"
                items={[
                  { label: "Regular FSRS", color: "var(--chart-blue)" },
                  { label: "Fully optimized", color: "var(--chart-green)" },
                ]}
              />
              <LineChart
                start={comparison.start}
                end={comparison.exam}
                series={series}
              />
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Schedule</th>
                      <th>Attempt time</th>
                      <th>State before</th>
                      <th>Rating</th>
                      <th>
                        Modeled recall
                        <br />
                        before → after
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {CARD_STRATEGIES.flatMap((key) => {
                      const trace = selected.strategies[key];
                      const rows = trace.timeline.attempts.map((attempt, index) => (
                        <tr key={`${key}-${index}`}>
                          <td>{STRATEGY_LABELS[key]}</td>
                          <td>{dateTime(attempt.at)}</td>
                          <td>{attempt.state}</td>
                          <td>{attempt.rating}</td>
                          <td>
                            {formatPercent(attempt.before)} → {formatPercent(attempt.after)}
                          </td>
                        </tr>
                      ));
                      rows.push(
                        <tr key={`${key}-exam`}>
                          <td>{STRATEGY_LABELS[key]} at exam</td>
                          <td>{dateTime(comparison.exam)}</td>
                          <td>—</td>
                          <td>—</td>
                          <td>{formatPercent(trace.timeline.points.at(-1)?.[1])}</td>
                        </tr>,
                      );
                      return rows;
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </details>
  );
}

function BackwardReport({
  result,
  points,
  point,
  pointIndex,
  attendance,
  forecast,
  onPoint,
  onAttendance,
}: {
  result: ReverseResult;
  points: ReversePoint[];
  point: ReversePoint | null;
  pointIndex: number;
  attendance: number;
  forecast: Forecast | null;
  onPoint: (index: number) => void;
  onAttendance: (index: number) => void;
}) {
  const fixedStart = result.frontier_mode === "fixed_start";
  const manualTradeoff =
    result.goal === "frontier" &&
    (!result.frontier_mode || result.frontier_mode === "manual");
  const labelGoal = fixedStart ? "workload" : result.goal;
  const passing = points.filter((item) => item.passed);
  const best = points.filter((item) => item.best);
  const partial = result.searches.some((search) => search.status === "partial");
  const preRevisionNote = preRevisionSummary(result.pre_revision_assumption);
  let summary = `${formatNumber(passing.length)} of ${formatNumber(
    points.length,
  )} checked candidates passed.`;
  if (partial) {
    summary += " Search incomplete.";
  }
  if (!best.length) {
    summary += " No tested candidate met all required goals.";
  } else if (manualTradeoff) {
    summary +=
      " The latest passing date is marked for each daily cap with a passing candidate.";
  } else {
    const label =
      result.workload?.method === "automatic"
        ? "Lowest validated cap found"
        : result.workload?.method === "full_scan"
          ? "Minimum passing cap in the selected range"
          : result.start_search?.method === "automatic"
            ? "Latest validated start found"
            : result.start_search?.method === "full_scan"
              ? "Latest passing start in the selected range"
              : result.intake_search?.method === "full_scan"
                ? "Best passing limit in the selected range"
                : "Best tested candidate";
    summary += ` ${label}: ${candidateLabel(best[0]!, labelGoal)}.`;
    if (fixedStart) {
      summary += ` Fixed revision start: ${String(
        (result.config.reverse as Record<string, unknown>)?.frontier_date ?? "",
      )}.`;
    }
    if (result.frontier_mode === "fixed_cap") {
      summary += ` Fixed revision cap: ${formatNumber(
        best[0]!.daily_cap,
      )} attempts/day.`;
    }
    if (result.goal === "intake") {
      summary += ` ${formatNumber(best[0]!.new_starts)} projected new starts before the exam.`;
    }
    if (
      result.goal === "catch_up" &&
      result.prior_daily_cap !== null &&
      result.additional_daily_capacity !== null
    ) {
      summary += ` Additional daily capacity above ${formatNumber(
        result.prior_daily_cap,
      )} attempts: ${formatNumber(result.additional_daily_capacity)}.`;
    }
  }
  if (result.workload?.method === "automatic" && result.workload.estimated_cap !== null) {
    summary += ` Initial estimate: ${formatNumber(
      result.workload.estimated_cap,
    )} attempts/day.`;
  }
  return (
    <>
      {result.notice ? <p className={styles.notice}>{result.notice}</p> : null}
      <h2>Search results</h2>
      <p className={styles.notice}>{summary}</p>
      {preRevisionNote ? <p className={styles.muted}>{preRevisionNote}</p> : null}
      {result.history ? (
        <p className={styles.muted}>
          As of {result.history.as_of}, the regular FSRS replay used{" "}
          {formatNumber(result.history.attempts)} attempts on{" "}
          {result.history.attended.length} prior study days. Missed dates:{" "}
          {result.history.missed.join(", ") || "none"}.
        </p>
      ) : null}
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Daily cap</th>
              <th>Study days</th>
              <th>Expected attempts/day</th>
              <th>Expected recalls</th>
              <th>Expected new starts</th>
              <th>Validation</th>
            </tr>
          </thead>
          <tbody>
            {points.map((item, index) => {
              const recalls = item.forecasts[0]?.recalls.reduce(
                (sum, value) => sum + value,
                0,
              );
              return (
                <tr key={index}>
                  <td>{candidateLabel(item, labelGoal)}</td>
                  <td>{item.daily_cap ?? "No cap"}</td>
                  <td>{item.usable_days}</td>
                  <td>
                    {item.attempts_per_day === null ? "–" : formatNumber(item.attempts_per_day)}
                  </td>
                  <td>{recalls === undefined ? "–" : formatNumber(recalls)}</td>
                  <td>{item.new_starts === null ? "–" : formatNumber(item.new_starts)}</td>
                  <td>
                    {item.unavailable_reason ??
                      (item.best ? "Best tested pass" : item.passed ? "Passed" : "Shortfall")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={styles.controls}>
        <label>
          <span>Candidate details</span>
          <select
            value={pointIndex}
            onChange={(event) => onPoint(Number(event.target.value))}
          >
            {points.map((item, index) =>
              item.forecasts.length ? (
                <option key={index} value={index}>
                  {manualTradeoff ? `${item.daily_cap} attempts/day · ` : ""}
                  {candidateLabel(item, labelGoal)}
                </option>
              ) : null,
            )}
          </select>
        </label>
        <label>
          <span>Attendance scenario</span>
          <select
            value={attendance}
            disabled={!point}
            onChange={(event) => onAttendance(Number(event.target.value))}
          >
            {(point?.forecasts ?? []).map((item, index) => (
              <option key={index} value={index}>
                {item.pattern === "full"
                  ? "Full attendance"
                  : `${item.extra_misses} missed · ${item.pattern}`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={styles.muted}>
        {forecast
          ? `${formatNumber(forecast.attempts)} expected attempts · ${formatNumber(
              (forecast.joint_success_with_c_target ?? forecast.joint_success) * 100,
            )}% of ${forecast.rollouts} rollouts meet all required goals.`
          : "No candidate forecast available."}
      </p>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Tier</th>
              <th>Already in study</th>
              <th>Started during revision</th>
              <th>Untouched</th>
            </tr>
          </thead>
          <tbody>
            {(forecast?.tiers ?? []).map((tier, index) => (
              <tr key={index}>
                <td>{"ABC"[index]}</td>
                <td>
                  <CohortCell cohort={tier.existing} required={tier.existing_protected} />
                </td>
                <td>
                  <CohortCell cohort={tier.new} />
                </td>
                <td>{formatNumber(tier.untouched_cards)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className={styles.section}>
        <summary>Inputs used for this search</summary>
        <pre className={styles.audit}>
          {JSON.stringify(
            { settings: result.config, resolved: result.effective_inputs },
            null,
            2,
          )}
        </pre>
      </details>
    </>
  );
}

import { FsrsCardsApiError, type RevisionSimulationJobOut } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { downloadText } from "../../platform/download";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { profileStorage } from "../../shell/profileStorage";
import { ExamCalendar } from "./ExamCalendar";
import {
  asSimulationResult,
  buildRequest,
  defaultForm,
  DEFAULT_WORKERS,
  forecastOf,
  formFromDefaults,
  formatNumber,
  formatPercent,
  parseResultImport,
  parseSettingsImport,
  resultExport,
  settingsExport,
  STORAGE_FORM,
  STORAGE_JOB,
  STRATEGY_IDS,
  strategyLabel,
  WORKER_CHOICES,
  zonedDateOf,
  type CardResult,
  type SimulatorForm,
  type SimulatorTab,
  type SimulatorWorkers,
  type SimulationResult,
  type TierForm,
} from "./revisionSimulatorModel";
import styles from "./RevisionSimulatorPanel.module.css";

const MODE_OPTIONS = [
  ["protect_ab_maximize_c", "Protect A and B, maximize C"],
  ["protect_ab", "Protect A and B, minimize work"],
  ["protect_a", "Protect A only"],
] as const;
const PATTERN_OPTIONS = [
  ["both", "Full and final absence"],
  ["full", "Full absence"],
  ["scattered", "Scattered absence"],
  ["final", "Final absence"],
  ["none", "No absence"],
] as const;
const GOAL_OPTIONS = [
  ["workload", "Minimum daily workload"],
  ["start", "Latest start"],
  ["catch_up", "Catch up after missed days"],
  ["intake", "New-card intake"],
  ["frontier", "Feasible frontier"],
] as const;

function errorText(caught: unknown): string {
  if (caught instanceof FsrsCardsApiError || caught instanceof Error) {
    return caught.message;
  }
  return "The revision simulation failed.";
}

function storedForm(): SimulatorForm | null {
  try {
    const raw = profileStorage()?.getItem(STORAGE_FORM);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    return { ...defaultForm(), ...(parsed as Partial<SimulatorForm>) };
  } catch {
    return null;
  }
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </Field>
  );
}

function TierFields({
  name,
  value,
  onChange,
}: {
  name: string;
  value: TierForm;
  onChange: (patch: Partial<TierForm>) => void;
}) {
  return (
    <div className={styles.tier}>
      <h4>{name}</h4>
      <div className={styles.grid}>
        <NumberField
          label="Studied"
          value={value.studied}
          min={0}
          onChange={(studied) => onChange({ studied })}
        />
        <NumberField
          label="Unseen"
          value={value.unseen}
          min={0}
          onChange={(unseen) => onChange({ unseen })}
        />
        <NumberField
          label="Stability (days)"
          value={value.stabilityDays}
          min={0}
          step={0.1}
          onChange={(stabilityDays) => onChange({ stabilityDays })}
        />
        <NumberField
          label="Difficulty"
          value={value.difficulty}
          min={1}
          max={10}
          step={0.1}
          onChange={(difficulty) => onChange({ difficulty })}
        />
        <NumberField
          label="Importance"
          value={value.importanceWeight}
          min={0}
          step={0.1}
          onChange={(importanceWeight) => onChange({ importanceWeight })}
        />
        <Field label="Recall target">
          <input
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={value.recallTarget}
            placeholder="none"
            onChange={(event) => onChange({ recallTarget: event.target.value })}
          />
        </Field>
      </div>
    </div>
  );
}

function TimelineChart({ card }: { card: CardResult }) {
  const width = 540;
  const height = 170;
  const pad = 22;
  const series = card.strategies.map((strategy) => ({
    policy: strategy.policy,
    points: strategy.trace.timeline.points,
  }));
  const longest = Math.max(2, ...series.map((entry) => entry.points.length));
  const x = (index: number) =>
    pad + (index / Math.max(1, longest - 1)) * (width - pad * 2);
  const y = (value: number) =>
    height - pad - Math.max(0, Math.min(1, value)) * (height - pad * 2);
  return (
    <svg
      className={styles.chart}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Recall timeline for card ${card.card_id}`}
    >
      <line
        x1={pad}
        x2={width - pad}
        y1={y(0.9)}
        y2={y(0.9)}
        stroke="var(--border)"
        strokeDasharray="4 4"
      />
      {series.map((entry, index) => (
        <polyline
          key={entry.policy}
          fill="none"
          stroke={index === 0 ? "var(--text-muted)" : "var(--accent)"}
          strokeWidth={2}
          points={entry.points
            .map((point, pointIndex) => `${x(pointIndex)},${y(point[1])}`)
            .join(" ")}
        />
      ))}
      <text x={pad} y={height - 6} className={styles.chartLabel}>
        Revision start
      </text>
      <text x={width - pad} y={height - 6} textAnchor="end" className={styles.chartLabel}>
        Exam
      </text>
      {series.map((entry, index) => (
        <text
          key={`${entry.policy}-label`}
          x={pad}
          y={pad + index * 14}
          className={styles.chartLabel}
          fill={index === 0 ? "var(--text-muted)" : "var(--accent)"}
        >
          {strategyLabel(entry.policy)}
        </text>
      ))}
    </svg>
  );
}

function StrategyTable({ result }: { result: SimulationResult }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Strategy</th>
          <th>Protection</th>
          <th>Attempts</th>
          <th>Joint</th>
          <th>A recall</th>
          <th>B recall</th>
          <th>C recall</th>
        </tr>
      </thead>
      <tbody>
        {result.strategies.map((strategy) => {
          const forecast = forecastOf(strategy.alternative);
          return (
            <tr key={strategy.policy}>
              <td>{strategyLabel(strategy.policy)}</td>
              <td>day {strategy.alternative.policy.protection_start}</td>
              <td>{forecast?.attempts ?? "—"}</td>
              <td>{formatPercent(forecast?.joint_success)}</td>
              {[0, 1, 2].map((tierIndex) => {
                const tier = forecast?.tiers[tierIndex];
                const expected = tier?.existing.expected_recalls;
                const target = tier?.existing.target_cards;
                return (
                  <td key={tierIndex}>
                    {formatNumber(expected)}
                    {target !== null && target !== undefined
                      ? ` / ${formatNumber(target)}`
                      : ""}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ReverseSection({ result }: { result: SimulationResult }) {
  const reverse = result.reverse;
  if (!reverse?.search) {
    return null;
  }
  const best = reverse.search.best;
  return (
    <section className={styles.section}>
      <h3>Backward candidates</h3>
      <p className={styles.muted}>
        Goal: {reverse.goal}. Best:{" "}
        {Array.isArray(best) ? best.join(", ") : best ?? "—"}.
      </p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Value</th>
            <th>Usable days</th>
            <th>Calendar days</th>
            <th>Daily cap</th>
            <th>Attempts/day</th>
            <th>New starts</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {reverse.search.points.map((point) => (
            <tr key={`${point.value}-${point.daily_cap}`}>
              <td>{point.value}</td>
              <td>{point.usable_days}</td>
              <td>{point.calendar_days_before_exam}</td>
              <td>{point.daily_cap}</td>
              <td>{formatNumber(point.expected_attempts_per_day)}</td>
              <td>{formatNumber(point.expected_new_starts)}</td>
              <td>
                {point.passed ? "passed" : point.unavailable_reason ?? "not passed"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function RevisionSimulatorPanel() {
  const { client } = useServices();
  const [form, setForm] = useState<SimulatorForm>(() => storedForm() ?? defaultForm());
  const [workerChoices, setWorkerChoices] =
    useState<SimulatorWorkers[]>(WORKER_CHOICES);
  const [tab, setTab] = useState<SimulatorTab>("forward");
  const [job, setJob] = useState<RevisionSimulationJobOut | null>(null);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [runError, setRunError] = useState<string | null>(null);
  const [loadingDefaults, setLoadingDefaults] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const settingsInput = useRef<HTMLInputElement | null>(null);
  const resultInput = useRef<HTMLInputElement | null>(null);

  const update = useCallback((patch: Partial<SimulatorForm>) => {
    setForm((current) => ({ ...current, ...patch }));
  }, []);

  const updateTier = useCallback(
    (index: number, patch: Partial<TierForm>) => {
      setForm((current) => {
        const next: [TierForm, TierForm, TierForm] = [...current.tiers];
        next[index] = { ...next[index]!, ...patch };
        return { ...current, tiers: next };
      });
    },
    [],
  );

  useEffect(() => {
    const saved = storedForm();
    if (saved) {
      setForm(saved);
    }
    let disposed = false;
    if (!saved) {
      setLoadingDefaults(true);
    }
    void client
      .getRevisionSimulationDefaults()
      .then((defaults) => {
        if (disposed) {
          return;
        }
        const allowed = defaults.workers.filter(
          (value): value is SimulatorWorkers =>
            WORKER_CHOICES.includes(value as SimulatorWorkers),
        );
        if (allowed.length > 0) {
          setWorkerChoices(allowed);
        }
        if (!saved) {
          setForm(formFromDefaults(defaults));
        } else if (!allowed.includes(saved.workers)) {
          const fallback = allowed[0] ?? DEFAULT_WORKERS;
          setForm({ ...saved, workers: fallback });
        }
      })
      .catch(() => {
        if (!disposed) {
          setNotice(
            saved
              ? "Profile defaults could not be loaded; saved settings are in use."
              : "Profile defaults could not be loaded; the generic FSRS-6 preset is in use.",
          );
        }
      })
      .finally(() => {
        if (!disposed) {
          setLoadingDefaults(false);
        }
      });
    return () => {
      disposed = true;
    };
  }, [client]);

  useEffect(() => {
    try {
      profileStorage()?.setItem(STORAGE_FORM, JSON.stringify(form));
    } catch {
      // Storage may be unavailable; the form still works for this mount.
    }
  }, [form]);

  useEffect(() => {
    const jobId = profileStorage()?.getItem(STORAGE_JOB);
    if (!jobId) {
      return;
    }
    let disposed = false;
    void client
      .getRevisionSimulation(jobId)
      .then((next) => {
        if (!disposed) {
          setJob(next);
        }
      })
      .catch(() => {
        try {
          profileStorage()?.removeItem(STORAGE_JOB);
        } catch {
          // Ignore storage failures.
        }
      });
    return () => {
      disposed = true;
    };
  }, [client]);

  useEffect(() => {
    if (!job || (job.status !== "queued" && job.status !== "running")) {
      return;
    }
    const timer = window.setTimeout(() => {
      void client
        .getRevisionSimulation(job.job_id)
        .then((next) => {
          setJob(next);
          if (next.status === "succeeded") {
            const parsed = asSimulationResult(next.result);
            if (parsed) {
              setResult(parsed);
              setSelectedCardId(parsed.card_comparison?.cards[0]?.card_id ?? null);
            }
            setRunError(null);
            try {
              profileStorage()?.removeItem(STORAGE_JOB);
            } catch {
              // Ignore storage failures.
            }
          } else if (next.status === "failed") {
            setRunError(next.error?.message ?? "The revision simulation failed.");
          }
        })
        .catch((caught: unknown) => {
          setRunError(errorText(caught));
        });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [client, job]);

  const active = job?.status === "queued" || job?.status === "running";

  async function run() {
    const built = buildRequest(form, tab);
    if (built.errors.length > 0) {
      setErrors(built.errors);
      return;
    }
    setErrors([]);
    setRunError(null);
    setNotice(null);
    setResult(null);
    setSelectedCardId(null);
    try {
      const accepted = await client.createRevisionSimulation(
        built.request,
        form.workers,
      );
      try {
        profileStorage()?.setItem(STORAGE_JOB, accepted.job_id);
      } catch {
        // Ignore storage failures.
      }
      const next = await client.getRevisionSimulation(accepted.job_id);
      setJob(next);
    } catch (caught) {
      setRunError(errorText(caught));
    }
  }

  async function importFile(
    file: File | undefined,
    handler: (text: string) => void,
  ) {
    if (!file) {
      return;
    }
    handler(await file.text());
  }

  const selectedCard = useMemo(
    () =>
      result?.card_comparison?.cards.find(
        (card) => card.card_id === selectedCardId,
      ) ?? result?.card_comparison?.cards[0] ?? null,
    [result, selectedCardId],
  );

  const calendarStart = form.startDay;
  const calendarExam = `${form.examDay}T${String(form.dayStartHour).padStart(2, "0")}:00`;
  const offDays = useMemo(() => new Set(form.offDays), [form.offDays]);

  return (
    <div className={styles.panel} data-testid="revision-simulator-panel">
      <header className={styles.header}>
        <h2 className={styles.title}>Revision simulator</h2>
        <span className={styles.badge}>Simulated</span>
        <span className={styles.spacer} />
        <button
          className={styles.button}
          type="button"
          onClick={() => settingsInput.current?.click()}
        >
          Import settings
        </button>
        <button
          className={styles.button}
          type="button"
          onClick={() =>
            downloadText(
              "revision-simulator-settings.json",
              settingsExport(form),
              "application/json",
            )
          }
        >
          Export settings
        </button>
        <button
          className={styles.button}
          type="button"
          onClick={() => resultInput.current?.click()}
        >
          Import result
        </button>
        <button
          className={styles.button}
          type="button"
          disabled={result === null}
          onClick={() => {
            if (result) {
              downloadText(
                `revision-simulation-${result.run_id}.json`,
                resultExport(result),
                "application/json",
              );
            }
          }}
        >
          Export result
        </button>
        <HelpButton
          topic="revision-simulator"
          hint="Simulates a synthetic revision plan from tier counts and an FSRS preset; it never changes your cards."
          subject="the Revision simulator"
        />
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Planning direction">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "forward"}
          className={tab === "forward" ? styles.tabActive : styles.tab}
          onClick={() => setTab("forward")}
        >
          Forward planning
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "backward"}
          className={tab === "backward" ? styles.tabActive : styles.tab}
          onClick={() => setTab("backward")}
        >
          Backward planning
        </button>
      </div>

      <div className={styles.columns}>
        <div className={styles.formColumn}>
          <section className={styles.section}>
            <h3>Collection</h3>
            <p className={styles.muted}>
              Tier A is always protected, Tier B for every mode except A-only,
              and Tier C only when it has a target.
            </p>
            <TierFields
              name="Tier A"
              value={form.tiers[0]}
              onChange={(patch) => updateTier(0, patch)}
            />
            <TierFields
              name="Tier B"
              value={form.tiers[1]}
              onChange={(patch) => updateTier(1, patch)}
            />
            <TierFields
              name="Tier C"
              value={form.tiers[2]}
              onChange={(patch) => updateTier(2, patch)}
            />
          </section>

          <section className={styles.section}>
            <h3>FSRS preset</h3>
            <div className={styles.grid}>
              <NumberField
                label="Desired retention"
                value={form.desiredRetention}
                min={0.01}
                max={0.99}
                step={0.01}
                onChange={(desiredRetention) => update({ desiredRetention })}
              />
              <NumberField
                label="Maximum interval (days)"
                value={form.maximumInterval}
                min={1}
                onChange={(maximumInterval) => update({ maximumInterval })}
              />
              <Field label="Learning steps (seconds)">
                <input
                  value={form.learningSteps}
                  onChange={(event) =>
                    update({ learningSteps: event.target.value })
                  }
                />
              </Field>
              <Field label="Relearning steps (seconds)">
                <input
                  value={form.relearningSteps}
                  onChange={(event) =>
                    update({ relearningSteps: event.target.value })
                  }
                />
              </Field>
            </div>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={form.enableFuzzing}
                onChange={(event) =>
                  update({ enableFuzzing: event.target.checked })
                }
              />
              Enable interval fuzzing
            </label>
            <Field label="FSRS-6 parameters (21 values)">
              <textarea
                rows={3}
                value={form.parameters}
                onChange={(event) => update({ parameters: event.target.value })}
              />
            </Field>
            <p className={styles.muted}>
              Profile preset: {form.presetId.slice(0, 8)}… The parameters start
              from the profile&apos;s default preset, or the library&apos;s
              generic FSRS-6 preset when the profile has none.
            </p>
          </section>

          <section className={styles.section}>
            <h3>Exam window</h3>
            <div className={styles.grid}>
              <Field label="Revision start day">
                <input
                  type="date"
                  value={form.startDay}
                  onChange={(event) => update({ startDay: event.target.value })}
                />
              </Field>
              <Field label="Exam day">
                <input
                  type="date"
                  value={form.examDay}
                  onChange={(event) => update({ examDay: event.target.value })}
                />
              </Field>
              <Field label="Time zone">
                <input
                  value={form.timeZone}
                  onChange={(event) => update({ timeZone: event.target.value })}
                />
              </Field>
              <NumberField
                label="Day start hour"
                value={form.dayStartHour}
                min={0}
                max={23}
                onChange={(dayStartHour) => update({ dayStartHour })}
              />
              <NumberField
                label="Daily attempt cap"
                value={form.dailyAttemptCap}
                min={0}
                max={5000}
                onChange={(dailyAttemptCap) => update({ dailyAttemptCap })}
              />
            </div>
            <ExamCalendar
              startDay={calendarStart}
              examAt={calendarExam}
              todayDay={zonedDateOf(new Date().toISOString(), form.timeZone)}
              dayStartHour={form.dayStartHour}
              offDays={offDays}
              dayCaps={form.dayCaps}
              onOffDaysChange={(next) =>
                update({ offDays: [...next].sort() })
              }
              onDayCapInput={(day, value) =>
                update({ dayCaps: { ...form.dayCaps, [day]: value } })
              }
            />
          </section>

          <section className={styles.section}>
            <h3>Protection and strategies</h3>
            <div className={styles.grid}>
              <Field label="Protection mode">
                <select
                  value={form.mode}
                  onChange={(event) =>
                    update({ mode: event.target.value as SimulatorForm["mode"] })
                  }
                >
                  {MODE_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Absence pattern">
                <select
                  value={form.pattern}
                  onChange={(event) =>
                    update({
                      pattern: event.target.value as SimulatorForm["pattern"],
                    })
                  }
                >
                  {PATTERN_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <NumberField
                label="Seed"
                value={form.seed}
                min={0}
                onChange={(seed) => update({ seed })}
              />
              <NumberField
                label="Search rollouts"
                value={form.searchRollouts}
                min={1}
                max={20}
                onChange={(searchRollouts) => update({ searchRollouts })}
              />
              <NumberField
                label="Validation rollouts"
                value={form.validationRollouts}
                min={1}
                max={20}
                onChange={(validationRollouts) =>
                  update({ validationRollouts })
                }
              />
              <NumberField
                label="Seconds per attempt"
                value={form.attemptSeconds}
                min={1}
                onChange={(attemptSeconds) => update({ attemptSeconds })}
              />
            </div>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={form.timingSearch === "full_scan"}
                onChange={(event) =>
                  update({
                    timingSearch: event.target.checked ? "full_scan" : "soo",
                  })
                }
              />
              Exhaustive timing search
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={form.tiers[2].recallTarget.trim() !== ""}
                onChange={(event) =>
                  updateTier(2, {
                    recallTarget: event.target.checked
                      ? form.tiers[2].recallTarget.trim() || "0.80"
                      : "",
                  })
                }
              />
              Protect Tier C
            </label>
            <Field label="Protection quota (empty = search)">
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={form.fixedProtectionQuota}
                onChange={(event) =>
                  update({ fixedProtectionQuota: event.target.value })
                }
              />
            </Field>
            {tab === "forward" ? (
              <div className={styles.strategies}>
                {STRATEGY_IDS.map((strategy) => (
                  <label key={strategy} className={styles.check}>
                    <input
                      type="checkbox"
                      checked={form.strategies.includes(strategy)}
                      onChange={(event) =>
                        update({
                          strategies: event.target.checked
                            ? [...form.strategies, strategy]
                            : form.strategies.filter(
                                (value) => value !== strategy,
                              ),
                        })
                      }
                    />
                    {strategyLabel(strategy)}
                  </label>
                ))}
                <NumberField
                  label="Card samples per tier"
                  value={form.cardSamplePerTier}
                  min={0}
                  max={100}
                  onChange={(cardSamplePerTier) =>
                    update({ cardSamplePerTier })
                  }
                />
              </div>
            ) : null}
          </section>

          <section className={styles.section}>
            <h3>New cards and relearning</h3>
            <div className={styles.grid}>
              <Field label="New-card policy">
                <select
                  value={form.newCardMode}
                  onChange={(event) =>
                    update({
                      newCardMode: event.target.value as SimulatorForm["newCardMode"],
                    })
                  }
                >
                  <option value="none">No new cards</option>
                  <option value="capped">Capped new cards</option>
                </select>
              </Field>
              <NumberField
                label="New cards per day"
                value={form.newCardsPerDay}
                min={0}
                onChange={(newCardsPerDay) => update({ newCardsPerDay })}
              />
              <NumberField
                label="Regular new per day"
                value={form.regularNewPerDay}
                min={0}
                onChange={(regularNewPerDay) => update({ regularNewPerDay })}
              />
            </div>
            <div className={styles.tierChoices}>
              {[1, 2, 3].map((tier) => (
                <label key={tier} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={form.allowedNewTiers.includes(tier)}
                    onChange={(event) =>
                      update({
                        allowedNewTiers: event.target.checked
                          ? [...form.allowedNewTiers, tier].sort()
                          : form.allowedNewTiers.filter(
                              (value) => value !== tier,
                            ),
                      })
                    }
                  />
                  Allow new starts in Tier {String.fromCharCode(64 + tier)}
                </label>
              ))}
            </div>
            <div className={styles.tierChoices}>
              {[1, 2, 3].map((tier) => (
                <label key={tier} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={form.additionalNewTiers.includes(tier)}
                    onChange={(event) =>
                      update({
                        additionalNewTiers: event.target.checked
                          ? [...form.additionalNewTiers, tier].sort()
                          : form.additionalNewTiers.filter(
                              (value) => value !== tier,
                            ),
                      })
                    }
                  />
                  Extra new starts in Tier {String.fromCharCode(64 + tier)}
                </label>
              ))}
            </div>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={form.maximizeNewStarts}
                onChange={(event) =>
                  update({ maximizeNewStarts: event.target.checked })
                }
              />
              Maximize new starts
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={form.reassessVitalRelearning}
                onChange={(event) =>
                  update({ reassessVitalRelearning: event.target.checked })
                }
              />
              Reassess vital relearning
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={form.reassessHighYieldRelearning}
                onChange={(event) =>
                  update({ reassessHighYieldRelearning: event.target.checked })
                }
              />
              Reassess high-yield relearning
            </label>
          </section>

          {tab === "backward" ? (
            <section className={styles.section}>
              <h3>Backward search</h3>
              <div className={styles.grid}>
                <Field label="Goal">
                  <select
                    value={form.reverse.goal}
                    onChange={(event) =>
                      update({
                        reverse: {
                          ...form.reverse,
                          goal: event.target.value as SimulatorForm["reverse"]["goal"],
                        },
                      })
                    }
                  >
                    {GOAL_OPTIONS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Daily caps">
                  <input
                    value={form.reverse.dailyCaps}
                    onChange={(event) =>
                      update({
                        reverse: {
                          ...form.reverse,
                          dailyCaps: event.target.value,
                        },
                      })
                    }
                  />
                </Field>
                <Field label="Days before the exam">
                  <input
                    value={form.reverse.daysBeforeExam}
                    onChange={(event) =>
                      update({
                        reverse: {
                          ...form.reverse,
                          daysBeforeExam: event.target.value,
                        },
                      })
                    }
                  />
                </Field>
                <Field label="New-card caps">
                  <input
                    value={form.reverse.newCaps}
                    onChange={(event) =>
                      update({
                        reverse: {
                          ...form.reverse,
                          newCaps: event.target.value,
                        },
                      })
                    }
                  />
                </Field>
                <Field label="Pre-revision basis">
                  <select
                    value={form.reverse.preRevision}
                    onChange={(event) =>
                      update({
                        reverse: {
                          ...form.reverse,
                          preRevision: event.target
                            .value as SimulatorForm["reverse"]["preRevision"],
                        },
                      })
                    }
                  >
                    <option value="no_study">No study</option>
                    <option value="regular_fsrs">Regular FSRS</option>
                  </select>
                </Field>
              </div>
            </section>
          ) : null}

          <section className={styles.runBar}>
            <label className={styles.field}>
              <span>Workers</span>
              <select
                value={form.workers}
                onChange={(event) =>
                  update({
                    workers: Number(event.target.value) as SimulatorWorkers,
                  })
                }
              >
                {workerChoices.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <button
              className={styles.primary}
              type="button"
              data-testid="revision-simulator-run"
              disabled={active || loadingDefaults}
              onClick={() => void run()}
            >
              {active ? "Simulating…" : "Run simulation"}
            </button>
            {loadingDefaults ? (
              <span className={styles.muted}>Loading profile defaults…</span>
            ) : null}
          </section>
          {errors.length > 0 ? (
            <ul className={styles.errors}>
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
          {runError !== null ? (
            <p className={styles.error} data-testid="revision-simulator-error">
              {runError}
            </p>
          ) : null}
          {notice !== null ? <p className={styles.muted}>{notice}</p> : null}
        </div>

        <div className={styles.resultColumn}>
          {job !== null ? (
            <div className={styles.status} data-testid="revision-simulator-status">
              <strong>{job.status}</strong>
              <span>{job.phase}</span>
              <div className={styles.progressTrack}>
                <div
                  className={
                    job.progress === null ? styles.progressIndeterminate : styles.progress
                  }
                  style={
                    job.progress === null
                      ? undefined
                      : { width: `${Math.round(job.progress * 100)}%` }
                  }
                />
              </div>
              <span className={styles.muted}>
                {job.total > 0
                  ? `${job.completed} / ${job.total}`
                  : "preparing"}
              </span>
            </div>
          ) : null}

          {result === null ? (
            <div className={styles.empty}>
              <h3>No simulation yet</h3>
              <p>
                Set the synthetic collection and exam window, then run a
                forward comparison or a backward search. Nothing is written to
                your library.
              </p>
              <p className={styles.muted}>
                The worker default is{" "}
                {DEFAULT_WORKERS === form.workers
                  ? `${form.workers} workers`
                  : `${form.workers} workers, profile local`}
                .
              </p>
            </div>
          ) : (
            <>
              {result.warnings.map((warning) => (
                <p key={warning} className={styles.warning}>
                  {warning}
                </p>
              ))}
              <section className={styles.section}>
                <h3>Provenance</h3>
                <dl className={styles.provenance}>
                  <dt>Run</dt>
                  <dd>{result.run_id}</dd>
                  <dt>Engine</dt>
                  <dd>
                    {result.engine_id} {result.engine_version}
                  </dd>
                  <dt>Memory model</dt>
                  <dd>
                    {result.memory_model_id} {result.memory_model_version}
                  </dd>
                  <dt>Grade model</dt>
                  <dd>
                    {result.grade_model_id} {result.grade_model_version} (generic)
                  </dd>
                  <dt>Seed</dt>
                  <dd>{result.seed}</dd>
                  <dt>Snapshot</dt>
                  <dd>{result.snapshot_fingerprint}</dd>
                  <dt>Source</dt>
                  <dd>{result.source_fingerprint}</dd>
                </dl>
              </section>

              {result.strategies.length > 0 ? (
                <section className={styles.section}>
                  <h3>Strategy comparison</h3>
                  <StrategyTable result={result} />
                  {result.plan ? (
                    <p className={styles.muted}>
                      Chosen policy starts protection on day{" "}
                      {result.plan.adaptive.policy.protection_start};{" "}
                      {result.plan.candidates_evaluated} candidates evaluated
                      over {result.plan.eligible_days.length} eligible days.
                      Initial miss allowance:{" "}
                      {result.plan.initial_miss_allowance} days.
                    </p>
                  ) : null}
                </section>
              ) : null}

              <section className={styles.section}>
                <h3>Exam-day recall</h3>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Tier</th>
                      <th>Starting</th>
                      <th>No study</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2].map((tier) => (
                      <tr key={tier}>
                        <td>Tier {String.fromCharCode(65 + tier)}</td>
                        <td>
                          {formatNumber(result.starting_recall.expected_recalls[tier])}
                        </td>
                        <td>
                          {formatNumber(
                            result.no_study_projection.expected_recalls[tier],
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className={styles.muted}>
                  Starting projection at {result.starting_recall.at}; no-study
                  projection at {result.no_study_projection.at}.
                </p>
              </section>

              {result.card_comparison !== null &&
              result.card_comparison.cards.length > 0 ? (
                <section className={styles.section}>
                  <h3>Card comparison</h3>
                  <div className={styles.cardList}>
                    {result.card_comparison.cards.map((card) => (
                      <button
                        key={card.card_id}
                        type="button"
                        className={
                          selectedCard?.card_id === card.card_id
                            ? styles.cardActive
                            : styles.cardButton
                        }
                        onClick={() => setSelectedCardId(card.card_id)}
                      >
                        <span>Tier {String.fromCharCode(64 + card.tier)}</span>
                        <span>{card.card_id.slice(0, 8)}</span>
                        <span>{formatPercent(card.starting_recall)}</span>
                      </button>
                    ))}
                  </div>
                  {selectedCard !== null ? (
                    <>
                      <TimelineChart card={selectedCard} />
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>Strategy</th>
                            <th>Recall</th>
                            <th>Attempts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedCard.strategies.map((strategy) => (
                            <tr key={strategy.policy}>
                              <td>{strategyLabel(strategy.policy)}</td>
                              <td>{formatPercent(strategy.trace.recall)}</td>
                              <td>{strategy.trace.attempts}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  ) : null}
                </section>
              ) : null}

              <ReverseSection result={result} />
            </>
          )}
        </div>
      </div>

      <input
        ref={settingsInput}
        type="file"
        accept="application/json,.json"
        className={styles.hiddenInput}
        onChange={(event) => {
          void importFile(event.target.files?.[0], (text) => {
            const imported = parseSettingsImport(text);
            if (imported === null) {
              setNotice("That file is not a Revision Simulator settings export.");
              return;
            }
            setForm(
              workerChoices.includes(imported.workers)
                ? imported
                : { ...imported, workers: workerChoices[0] ?? DEFAULT_WORKERS },
            );
            setNotice("Settings imported.");
          });
          event.target.value = "";
        }}
      />
      <input
        ref={resultInput}
        type="file"
        accept="application/json,.json"
        className={styles.hiddenInput}
        onChange={(event) => {
          void importFile(event.target.files?.[0], (text) => {
            const imported = parseResultImport(text);
            if (imported === null) {
              setNotice("That file is not a Revision Simulator result export.");
              return;
            }
            setResult(imported);
            setJob(null);
            setSelectedCardId(imported.card_comparison?.cards[0]?.card_id ?? null);
            setNotice("Result imported; it renders without the server.");
          });
          event.target.value = "";
        }}
      />
    </div>
  );
}

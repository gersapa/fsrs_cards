import {
  FsrsCardsApiError,
  type DeckOut,
  type ExamPlanOut,
  type GradeModelArtifactOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import { ExamCalendar } from "./ExamCalendar";
import {
  addDays,
  localTodayISO,
  MAX_DAILY_ATTEMPTS,
  MAX_PLANNING_HORIZON_DAYS,
  WEEKDAY_LABELS,
} from "./examCalendarMath";
import {
  advisoryText,
  buildCreateExamPlan,
  DEFAULT_DAILY_ATTEMPTS,
  defaultExamAt,
  shortCardId,
  summarizeGradeModel,
  summarizePlan,
  type PlannerScenarioInput,
} from "./examPlannerModel";
import { PersonalizationNotice } from "./PersonalizationNotice";
import { PolicyComparisonSection } from "./PolicyComparisonSection";
import styles from "./ExamPlannerPanel.module.css";

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function errorText(caught: unknown): string {
  if (caught instanceof FsrsCardsApiError || caught instanceof Error) {
    return caught.message;
  }
  return "The exam plan request failed.";
}

export function ExamPlannerPanel({ instance }: PanelProps) {
  const { client } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [plan, setPlan] = useState<ExamPlanOut | null>(null);
  const [examAt, setExamAt] = useState(() => defaultExamAt());
  const [startDay, setStartDay] = useState(() => localTodayISO());
  const [todayDay] = useState(() => localTodayISO());
  const [dayStartHour, setDayStartHour] = useState(4);
  const [dailyCap, setDailyCap] = useState(String(DEFAULT_DAILY_ATTEMPTS));
  const [totalCap, setTotalCap] = useState("");
  const [weekdayCaps, setWeekdayCaps] = useState<string[]>(() =>
    Array.from({ length: WEEKDAY_LABELS.length }, () => ""),
  );
  const [dayCaps, setDayCaps] = useState<Record<string, string>>({});
  const [offDays, setOffDays] = useState<Set<string>>(() => new Set());
  const [presetIds, setPresetIds] = useState("");
  const [cardIds, setCardIds] = useState("");
  const [tags, setTags] = useState("");
  const [excludeCardIds, setExcludeCardIds] = useState("");
  const [optimizer, setOptimizer] = useState<"greedy" | "monte_carlo">(
    "greedy",
  );
  const [personalizedModel, setPersonalizedModel] = useState(false);
  const [gradeModels, setGradeModels] = useState<GradeModelArtifactOut[]>([]);
  const [selectedGradeModelId, setSelectedGradeModelId] = useState<
    string | null
  >(null);
  const [storedModelsAvailable, setStoredModelsAvailable] = useState(true);
  const [uploadingGradeModel, setUploadingGradeModel] = useState(false);
  const [gradeModelError, setGradeModelError] = useState<string | null>(null);
  const [deckIds, setDeckIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const storedModels = client
      .listExamGradeModels()
      .then((models) => ({ available: true, models }))
      .catch((caught: unknown) => {
        if (caught instanceof FsrsCardsApiError && caught.status === 403) {
          return { available: false, models: [] as GradeModelArtifactOut[] };
        }
        throw caught;
      });
    Promise.all([
      client.listDecks(),
      client.getLatestExamPlan(),
      storedModels,
      client.getSettings(),
    ])
      .then(([nextDecks, latest, grade, settings]) => {
        if (!active) {
          return;
        }
        setDecks(nextDecks);
        setPlan(latest);
        setDayStartHour(settings.day_start_hour);
        setGradeModels((current) => {
          const loaded = new Set(
            grade.models.map((artifact) => artifact.artifact_id),
          );
          return [
            ...grade.models,
            ...current.filter(
              (artifact) => !loaded.has(artifact.artifact_id),
            ),
          ];
        });
        setStoredModelsAvailable(grade.available);
        if (
          latest !== null &&
          typeof latest.request?.personalized_model === "boolean"
        ) {
          setPersonalizedModel(latest.request.personalized_model);
        }
        const artifactId = latest?.request?.grade_model_artifact_id;
        if (typeof artifactId === "string") {
          setSelectedGradeModelId(artifactId);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(errorText(caught));
        }
      });
    return () => {
      active = false;
    };
  }, [client]);

  const uploadGradeModel = useCallback(
    async (file: File) => {
      setUploadingGradeModel(true);
      setGradeModelError(null);
      try {
        const artifact = await client.createExamGradeModel(file);
        setGradeModels((current) => [
          artifact,
          ...current.filter(
            (item) => item.artifact_id !== artifact.artifact_id,
          ),
        ]);
        setSelectedGradeModelId(artifact.artifact_id);
        setMessage(
          `Loaded a personalized model from ${artifact.total_observations} observations.`,
        );
      } catch (caught) {
        setGradeModelError(errorText(caught));
      } finally {
        setUploadingGradeModel(false);
      }
    },
    [client],
  );

  const scenario = useMemo<PlannerScenarioInput>(
    () => ({
      examAt,
      startDay,
      dailyAttemptCap: dailyCap,
      totalAttemptCap: totalCap,
      weekdayCaps,
      dayCaps,
      offDays,
      presetIds,
      cardIds,
      tags,
      excludeCardIds,
      optimizer,
      deckIds,
      personalizedModel,
      gradeModelArtifactId: selectedGradeModelId,
      dayStartHour,
    }),
    [
      cardIds,
      dailyCap,
      dayCaps,
      dayStartHour,
      deckIds,
      examAt,
      excludeCardIds,
      offDays,
      optimizer,
      personalizedModel,
      presetIds,
      selectedGradeModelId,
      startDay,
      tags,
      totalCap,
      weekdayCaps,
    ],
  );

  const create = useCallback(async () => {
    const built = buildCreateExamPlan(scenario);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.createExamPlan(built.body);
      setPlan(next);
      setMessage("Plan created. It is advisory and changes no due dates.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [client, scenario]);

  const replan = useCallback(async () => {
    if (plan === null) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.replanExamPlan(plan.plan_id);
      setPlan(next);
      setMessage("Replanned from the current card state.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [client, plan]);

  const rollingReplan = useCallback(async () => {
    if (plan === null) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.rollingReplanExamPlan(plan.plan_id, {
        evaluation_rollouts: 10,
        search_rollouts: 1,
      });
      setPlan(next);
      setMessage("Rolling replan used the real reviews since this plan was made.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [client, plan]);

  const summary = plan === null ? null : summarizePlan(plan);

  return (
    <section
      className={styles.panel}
      data-testid="exam-planner-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Exam optimization</p>
          <h1 className={styles.title}>Exam planner</h1>
        </div>
        <HelpButton
          topic="exam-planner"
          subject="Exam planner"
          hint="Build a read-only exam plan with the fsrs-exam-optimizer. Plans never change due dates or review logs."
        />
      </header>

      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <label className={styles.field}>
          <span>Revision start date</span>
          <input
            type="date"
            data-testid="exam-start-date"
            min={todayDay}
            value={startDay}
            onChange={(event) => setStartDay(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Exam date and time</span>
          <input
            type="datetime-local"
            data-testid="exam-date"
            min={`${addDays(startDay, 1)}T00:00`}
            max={`${addDays(startDay, MAX_PLANNING_HORIZON_DAYS)}T23:59`}
            value={examAt}
            onChange={(event) => setExamAt(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Daily attempt cap</span>
          <input
            type="number"
            min={0}
            max={MAX_DAILY_ATTEMPTS}
            value={dailyCap}
            onChange={(event) => setDailyCap(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Total attempt cap</span>
          <input
            type="number"
            min={0}
            placeholder="No total cap"
            value={totalCap}
            onChange={(event) => setTotalCap(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Optimizer</span>
          <select
            value={optimizer}
            onChange={(event) =>
              setOptimizer(event.target.value as "greedy" | "monte_carlo")
            }
          >
            <option value="greedy">Greedy (fast)</option>
            <option value="monte_carlo">Monte Carlo (slower)</option>
          </select>
        </label>
        <label className={styles.personalization}>
          <input
            type="checkbox"
            data-testid="personalized-model-toggle"
            checked={personalizedModel}
            onChange={(event) => setPersonalizedModel(event.target.checked)}
          />
          <span>
            Use my review history to personalize plans (experimental; off uses
            the generic preset)
          </span>
        </label>
        {storedModelsAvailable ? (
          <label className={styles.field}>
            <span>Stored grade model</span>
            <select
              data-testid="grade-model-select"
              value={selectedGradeModelId ?? ""}
              onChange={(event) =>
                setSelectedGradeModelId(event.target.value || null)
              }
            >
              <option value="">Fit from current history</option>
              {gradeModels.map((artifact) => (
                <option
                  key={artifact.artifact_id}
                  value={artifact.artifact_id}
                >
                  {`${artifact.label} · ${artifact.total_observations} obs · ${artifact.artifact_hash.slice(0, 8)}`}
                </option>
              ))}
            </select>
            <input
              type="file"
              accept="application/json,.json"
              data-testid="grade-model-file"
              disabled={uploadingGradeModel}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file !== undefined) {
                  void uploadGradeModel(file);
                }
                event.target.value = "";
              }}
            />
            <small className={styles.meta}>
              Local only. The export&apos;s review rows are read and discarded;
              only aggregate model probabilities are saved. A stored model takes
              precedence over the history checkbox.
            </small>
            {gradeModelError !== null ? (
              <span className={styles.error} role="alert">
                {gradeModelError}
              </span>
            ) : null}
          </label>
        ) : null}
        <fieldset className={`${styles.scope} ${styles.wide}`}>
          <legend>Attempt cap by weekday (blank uses the daily cap)</legend>
          <div className={styles.weekdayCaps}>
            {WEEKDAY_LABELS.map((label, index) => (
              <label key={label} className={styles.field}>
                <span>{WEEKDAY_NAMES[index]}</span>
                <input
                  type="number"
                  min={0}
                  max={MAX_DAILY_ATTEMPTS}
                  placeholder="Default"
                  value={weekdayCaps[index] ?? ""}
                  onChange={(event) =>
                    setWeekdayCaps((current) =>
                      current.map((value, position) =>
                        position === index
                          ? event.target.value
                          : value,
                      ),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <p className={styles.note}>
            Setting a weekday or day cap requires a daily attempt cap. The
            planner fills every study day automatically, so there is no list to
            keep complete by hand.
          </p>
        </fieldset>
        <div className={styles.wide}>
          <ExamCalendar
            startDay={startDay}
            examAt={examAt}
            todayDay={todayDay}
            dayStartHour={dayStartHour}
            offDays={offDays}
            dayCaps={dayCaps}
            onOffDaysChange={setOffDays}
            onDayCapInput={(day, value) =>
              setDayCaps((current) => {
                const next = { ...current };
                if (value.trim() === "") {
                  delete next[day];
                } else {
                  next[day] = value;
                }
                return next;
              })
            }
          />
        </div>
        <p className={styles.note}>
          Unpainted days are study days. Off days are sent as blackout dates;
          the optimizer never adds new cards.
        </p>
        <fieldset className={styles.scope}>
          <legend>Scope (blank means every eligible card)</legend>
          <label className={styles.field}>
            <span>Preset IDs</span>
            <input
              type="text"
              placeholder="Comma-separated preset IDs"
              value={presetIds}
              onChange={(event) => setPresetIds(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span>Tags</span>
            <input
              type="text"
              placeholder="Comma-separated tags"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span>Card IDs</span>
            <input
              type="text"
              placeholder="Comma-separated card IDs"
              value={cardIds}
              onChange={(event) => setCardIds(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span>Exclude card IDs</span>
            <input
              type="text"
              placeholder="Comma-separated card IDs"
              value={excludeCardIds}
              onChange={(event) => setExcludeCardIds(event.target.value)}
            />
          </label>
        </fieldset>
        <fieldset className={styles.decks}>
          <legend>Decks (none selected means all)</legend>
          {decks.map((deck) => (
            <label key={deck.deck_id} className={styles.deck}>
              <input
                type="checkbox"
                checked={deckIds.includes(deck.deck_id)}
                onChange={(event) =>
                  setDeckIds((current) =>
                    event.target.checked
                      ? [...current, deck.deck_id]
                      : current.filter((value) => value !== deck.deck_id),
                  )
                }
              />
              <span>{deck.name}</span>
            </label>
          ))}
        </fieldset>
        <p className={styles.note} data-testid="exam-new-card-note">
          The optimizer does not introduce new cards. It only schedules cards
          that already exist in the selected scope.
        </p>
        <div className={styles.actions}>
          <button className={styles.primary} type="submit" disabled={busy}>
            {busy ? "Planning…" : "Create plan"}
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => void replan()}
            disabled={busy || plan === null}
          >
            Replan
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => void rollingReplan()}
            disabled={busy || plan === null}
          >
            Rolling replan
          </button>
        </div>
      </form>

      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message !== null ? <p className={styles.message}>{message}</p> : null}
      {plan !== null ? (
        <PersonalizationNotice
          summary={summarizeGradeModel(plan.grade_model)}
        />
      ) : null}

      {plan !== null && summary !== null ? (
        <article className={styles.plan} data-testid="exam-plan-result">
          <header className={styles.planHeader}>
            <div>
              <h2>{plan.status.replaceAll("_", " ")}</h2>
              <p className={styles.meta}>
                {new Date(plan.exam_at).toLocaleString()} · {plan.optimizer} ·{" "}
                {plan.engine_id} {plan.engine_version}
              </p>
            </div>
            <span className={styles.badge}>{summary.dayCount} days</span>
          </header>

          {plan.stale ? (
            <p className={styles.stale} role="status">
              The card state changed since this plan was made. Replan or use
              rolling replan to refresh it.
            </p>
          ) : null}

          {plan.next_action ? (
            <div className={styles.next}>
              <h3>Next recommended</h3>
              <p>
                <strong>{shortCardId(plan.next_action.card_id)}</strong> ·
                plan order {plan.next_action.plan_order}
                {plan.next_action.due_at
                  ? ` · due ${new Date(plan.next_action.due_at).toLocaleString()}`
                  : ""}
              </p>
              <p className={styles.hint}>
                Advisory only: the normal queue and submission path are
                unchanged.
              </p>
            </div>
          ) : advisoryText(plan.advisory_reason) ? (
            <p className={styles.notice}>{advisoryText(plan.advisory_reason)}</p>
          ) : null}

          {plan.budget ? (
            <p className={styles.budget}>
              Today: {plan.budget.attempts_used}
              {plan.budget.attempts_allowed === null
                ? " attempts (no cap)"
                : ` / ${plan.budget.attempts_allowed} attempts`}
              {plan.budget.remaining === null
                ? ""
                : ` · ${plan.budget.remaining} remaining`}
              {" · "}
              {plan.budget.completed_reviews} reviews completed
            </p>
          ) : null}

          <dl className={styles.stats}>
            <div>
              <dt>Planned actions</dt>
              <dd>{summary.actionCount}</dd>
            </div>
            <div>
              <dt>Expected attempts</dt>
              <dd>{summary.expectedAttempts}</dd>
            </div>
            <div>
              <dt>Eligible cards</dt>
              <dd>{summary.eligibleCards ?? "—"}</dd>
            </div>
            <div>
              <dt>Weighted recall</dt>
              <dd>{summary.weightedRecall?.toFixed(3) ?? "—"}</dd>
            </div>
            <div>
              <dt>Δ vs baseline</dt>
              <dd>{summary.deltaRecall?.toFixed(3) ?? "—"}</dd>
            </div>
          </dl>

          <table className={styles.days}>
            <thead>
              <tr>
                <th>Study day</th>
                <th>Actions</th>
                <th>Attempts</th>
                <th>Cap</th>
              </tr>
            </thead>
            <tbody>
              {plan.days.map((day) => (
                <tr key={day.study_date}>
                  <td>{day.study_date}</td>
                  <td>
                    {day.actions
                      .map((action) => shortCardId(action.card_id))
                      .join(", ")}
                  </td>
                  <td>{day.expected_attempts}</td>
                  <td>{day.attempt_cap ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {plan.warnings.length > 0 ? (
            <ul className={styles.warnings}>
              {plan.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
        </article>
      ) : (
        <p className={styles.empty}>
          No exam plan yet. Create one from the current library; it stays a
          forecast and never changes scheduling state.
        </p>
      )}

      <PolicyComparisonSection
        scenario={scenario}
        onPersonalizedModelChange={setPersonalizedModel}
        onPlanActivated={(next) => {
          setPlan(next);
          if (typeof next.request?.personalized_model === "boolean") {
            setPersonalizedModel(next.request.personalized_model);
          }
          if (typeof next.request?.grade_model_artifact_id === "string") {
            setSelectedGradeModelId(next.request.grade_model_artifact_id);
          }
          setMessage("Activated the chosen strategy as the active plan.");
        }}
      />
    </section>
  );
}

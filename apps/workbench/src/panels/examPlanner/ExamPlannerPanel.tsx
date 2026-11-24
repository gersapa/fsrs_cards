import {
  FsrsCardsApiError,
  type DeckOut,
  type ExamPlanOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import {
  advisoryText,
  buildCreateExamPlan,
  DEFAULT_DAILY_ATTEMPTS,
  defaultExamAt,
  parseDailyAttemptCaps,
  shortCardId,
  summarizeGradeModel,
  summarizePlan,
} from "./examPlannerModel";
import { PersonalizationNotice } from "./PersonalizationNotice";
import { PolicyComparisonSection } from "./PolicyComparisonSection";
import styles from "./ExamPlannerPanel.module.css";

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
  const [dailyCap, setDailyCap] = useState(String(DEFAULT_DAILY_ATTEMPTS));
  const [dailyCaps, setDailyCaps] = useState("");
  const [totalCap, setTotalCap] = useState("");
  const [allowedDates, setAllowedDates] = useState("");
  const [blackoutDates, setBlackoutDates] = useState("");
  const [presetIds, setPresetIds] = useState("");
  const [cardIds, setCardIds] = useState("");
  const [tags, setTags] = useState("");
  const [excludeCardIds, setExcludeCardIds] = useState("");
  const [optimizer, setOptimizer] = useState<"greedy" | "monte_carlo">(
    "greedy",
  );
  const [personalizedModel, setPersonalizedModel] = useState(false);
  const [deckIds, setDeckIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([client.listDecks(), client.getLatestExamPlan()])
      .then(([nextDecks, latest]) => {
        if (!active) {
          return;
        }
        setDecks(nextDecks);
        setPlan(latest);
        if (
          latest !== null &&
          typeof latest.request?.personalized_model === "boolean"
        ) {
          setPersonalizedModel(latest.request.personalized_model);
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

  const create = useCallback(async () => {
    const parsedCaps = parseDailyAttemptCaps(dailyCaps);
    if (!parsedCaps.ok) {
      setError(parsedCaps.error);
      return;
    }
    const body = buildCreateExamPlan({
      examAt,
      dailyAttemptCap: dailyCap,
      dailyAttemptCaps: dailyCaps,
      totalAttemptCap: totalCap,
      allowedStudyDates: allowedDates,
      blackoutDates,
      presetIds,
      cardIds,
      tags,
      excludeCardIds,
      optimizer,
      deckIds,
      personalizedModel,
    });
    if (body === null) {
      setError("Choose a valid exam date and time.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.createExamPlan(body);
      setPlan(next);
      setMessage("Plan created. It is advisory and changes no due dates.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [
    allowedDates,
    blackoutDates,
    cardIds,
    client,
    dailyCap,
    dailyCaps,
    deckIds,
    examAt,
    excludeCardIds,
    optimizer,
    personalizedModel,
    presetIds,
    tags,
    totalCap,
  ]);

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
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <label className={styles.field}>
          <span>Exam date and time</span>
          <input
            type="datetime-local"
            value={examAt}
            onChange={(event) => setExamAt(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Daily attempt cap</span>
          <input
            type="number"
            min={0}
            value={dailyCap}
            onChange={(event) => setDailyCap(event.target.value)}
          />
        </label>
        <label className={`${styles.field} ${styles.wide}`}>
          <span>Per-date attempt caps</span>
          <textarea
            rows={3}
            data-testid="exam-per-date-caps"
            placeholder={"2026-12-01=120\n2026-12-02=80"}
            value={dailyCaps}
            onChange={(event) => setDailyCaps(event.target.value)}
          />
        </label>
        <p className={styles.note}>
          One YYYY-MM-DD=count per line. Per-date caps replace the daily attempt
          cap and must cover every allowed study day.
        </p>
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
        <label className={styles.field}>
          <span>Allowed study dates</span>
          <input
            type="text"
            placeholder="2026-12-01, 2026-12-02 (blank means all)"
            value={allowedDates}
            onChange={(event) => setAllowedDates(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>Blackout dates</span>
          <input
            type="text"
            placeholder="2026-12-05, 2026-12-06"
            value={blackoutDates}
            onChange={(event) => setBlackoutDates(event.target.value)}
          />
        </label>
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
                priority {plan.next_action.priority}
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
        examAt={examAt}
        dailyAttemptCap={dailyCap}
        dailyAttemptCaps={dailyCaps}
        optimizer={optimizer}
        deckIds={deckIds}
        personalizedModel={personalizedModel}
        onPersonalizedModelChange={setPersonalizedModel}
        onPlanActivated={(next) => {
          setPlan(next);
          if (typeof next.request?.personalized_model === "boolean") {
            setPersonalizedModel(next.request.personalized_model);
          }
          setMessage("Activated the chosen strategy as the active plan.");
        }}
      />
    </section>
  );
}

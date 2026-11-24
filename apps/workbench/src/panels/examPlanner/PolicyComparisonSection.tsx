import {
  FsrsCardsApiError,
  type CompareExamPolicies,
  type CreateExamPlanFromPolicy,
  type ExamPlanOut,
  type PolicyComparisonOut,
} from "@fsrs-cards/api-client";
import { useCallback, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import {
  buildCreateExamPlan,
  DEFAULT_DAILY_ATTEMPTS,
  defaultExamAt,
  parseDailyAttemptCaps,
  summarizeGradeModel,
} from "./examPlannerModel";
import { PersonalizationNotice } from "./PersonalizationNotice";
import styles from "./PolicyComparisonSection.module.css";

export const DEFAULT_COMPARISON_POLICIES = [
  "NO_REVIEWS",
  "REGULAR_FSRS",
  "FSRS_PLUS_OPTIMIZED",
  "FULLY_OPTIMIZED",
] as const;

export const POLICY_LABELS: Record<string, string> = {
  NO_REVIEWS: "No reviews",
  REGULAR_FSRS: "Regular FSRS",
  FSRS_PLUS_OPTIMIZED: "FSRS + optimized",
  FULLY_OPTIMIZED: "Fully optimized",
};

export interface PolicyResultSummary {
  policy: string;
  label: string;
  status: string;
  weightedRecall: number;
  attemptsUsed: number;
  attemptsAllowed: number | null;
  timeUsedSeconds: number | null;
  timeAllowedSeconds: number | null;
  standardError: number | null;
  ciLow: number | null;
  ciHigh: number | null;
}

export interface PrimaryComparisonSummary {
  difference: number;
  relative: number | null;
  standardError: number | null;
  ciLow: number | null;
  ciHigh: number | null;
}

export interface PolicyComparisonSummary {
  results: PolicyResultSummary[];
  primary: PrimaryComparisonSummary | null;
  evaluationRollouts: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Parse the neutral optimizer payload into the rows the section renders.
 * Unknown fields are ignored so a contract addition cannot break the pane.
 */
export function summarizePolicyComparison(
  payload: unknown,
): PolicyComparisonSummary {
  const root = asRecord(payload);
  const rows = Array.isArray(root?.policy_results)
    ? root.policy_results
    : [];
  const results = rows.flatMap((row): PolicyResultSummary[] => {
    const item = asRecord(row);
    if (item === null) {
      return [];
    }
    const policy = typeof item.policy === "string" ? item.policy : "";
    if (policy === "") {
      return [];
    }
    const uncertainty = asRecord(item.uncertainty);
    return [
      {
        policy,
        label: POLICY_LABELS[policy] ?? policy,
        status: typeof item.status === "string" ? item.status : "unknown",
        weightedRecall: asNumber(item.weighted_recall) ?? 0,
        attemptsUsed: asNumber(item.attempts_used) ?? 0,
        attemptsAllowed: asNumber(item.attempts_allowed),
        timeUsedSeconds: asNumber(item.time_used_seconds),
        timeAllowedSeconds: asNumber(item.time_allowed_seconds),
        standardError: asNumber(uncertainty?.standard_error),
        ciLow: asNumber(uncertainty?.ci_low),
        ciHigh: asNumber(uncertainty?.ci_high),
      },
    ];
  });

  const comparisons = asRecord(root?.comparisons);
  const primaryRow = asRecord(comparisons?.optimized_vs_regular);
  const primaryUncertainty = asRecord(primaryRow?.uncertainty);
  const difference =
    primaryRow === null ? null : asNumber(primaryRow.difference);
  const primary =
    difference === null
      ? null
      : {
          difference,
          relative:
            primaryRow === null ? null : asNumber(primaryRow.relative),
          standardError: asNumber(primaryUncertainty?.standard_error),
          ciLow: asNumber(primaryUncertainty?.ci_low),
          ciHigh: asNumber(primaryUncertainty?.ci_high),
        };

  return {
    results,
    primary,
    evaluationRollouts: asNumber(root?.evaluation_rollouts),
  };
}

export function isActionablePolicyStatus(status: string): boolean {
  return status === "feasible" || status === "partial";
}

export function selectablePolicyRows(
  summary: PolicyComparisonSummary | null,
): PolicyResultSummary[] {
  if (summary === null) {
    return [];
  }
  return summary.results.filter(
    (row) =>
      row.policy !== "NO_REVIEWS" && isActionablePolicyStatus(row.status),
  );
}

export function buildPolicyPlanRequest(
  request: CompareExamPolicies,
  policy: string,
): CreateExamPlanFromPolicy {
  const { policies: _policies, ...rest } = request;
  void _policies;
  return { ...rest, policy };
}

export function formatAttempts(
  used: number,
  allowed: number | null,
): string {
  return allowed === null ? `${used} (no cap)` : `${used} / ${allowed}`;
}

export function formatSeconds(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return value < 90 ? `${Math.round(value)} s` : `${(value / 60).toFixed(1)} min`;
}

export function formatTimePair(
  used: number | null,
  allowed: number | null,
): string {
  if (used === null && allowed === null) {
    return "—";
  }
  return `${formatSeconds(used)} / ${formatSeconds(allowed)}`;
}

export function formatUncertainty(
  standardError: number | null,
  low: number | null,
  high: number | null,
): string {
  if (standardError === null && low === null && high === null) {
    return "—";
  }
  const se =
    standardError === null ? "SE —" : `SE ${standardError.toFixed(3)}`;
  const ci =
    low === null || high === null
      ? "CI —"
      : `95% CI ${low.toFixed(3)} to ${high.toFixed(3)}`;
  return `${se} · ${ci}`;
}

export function formatSigned(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)}`;
}

export interface CompareRequestInput {
  examAt: string;
  dailyAttemptCap: string;
  dailyAttemptCaps?: string;
  optimizer: "greedy" | "monte_carlo";
  deckIds: string[];
  personalizedModel?: boolean;
}

/** Build the comparison request from the planner's form values.
 *
 * Review-time caps are unsupported by the optimizer contract, so the request
 * intentionally carries none of the planner's time-cap fields.
 */
export function buildCompareRequest(
  input: CompareRequestInput,
): CompareExamPolicies | null {
  const plan = buildCreateExamPlan(input);
  if (plan === null) {
    return null;
  }
  return {
    scenario_id: plan.scenario_id ?? null,
    exam_at: plan.exam_at,
    plan_start_at: plan.plan_start_at ?? null,
    daily_attempt_cap: plan.daily_attempt_cap,
    daily_attempt_caps: plan.daily_attempt_caps ?? null,
    total_attempt_cap: plan.total_attempt_cap ?? null,
    allowed_study_dates: plan.allowed_study_dates ?? null,
    blackout_dates: plan.blackout_dates ?? [],
    optimizer: plan.optimizer,
    personalized_model: plan.personalized_model ?? false,
    scope: plan.scope,
    policies: [...DEFAULT_COMPARISON_POLICIES],
    evaluation_rollouts: 10,
    search_rollouts: 1,
    search_seed: null,
    evaluation_seed: 0,
  };
}

function errorText(caught: unknown): string {
  if (caught instanceof FsrsCardsApiError || caught instanceof Error) {
    return caught.message;
  }
  return "The policy comparison failed.";
}

export interface PolicyComparisonSectionProps {
  examAt?: string;
  dailyAttemptCap?: string;
  dailyAttemptCaps?: string;
  optimizer?: "greedy" | "monte_carlo";
  deckIds?: string[];
  personalizedModel?: boolean;
  onPersonalizedModelChange?: (value: boolean) => void;
  onPlanActivated?: (plan: ExamPlanOut) => void;
}

export function PolicyComparisonSection({
  examAt,
  dailyAttemptCap,
  dailyAttemptCaps,
  optimizer,
  deckIds,
  personalizedModel,
  onPersonalizedModelChange,
  onPlanActivated,
}: PolicyComparisonSectionProps) {
  const { client } = useServices();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<PolicyComparisonOut | null>(
    null,
  );
  const [summary, setSummary] = useState<PolicyComparisonSummary | null>(null);
  const [selectedPolicy, setSelectedPolicy] = useState("FULLY_OPTIMIZED");
  const [activating, setActivating] = useState(false);
  const [activationMessage, setActivationMessage] = useState<string | null>(
    null,
  );
  const [lastRequest, setLastRequest] = useState<CompareExamPolicies | null>(
    null,
  );

  const compare = useCallback(async () => {
    const parsedCaps = parseDailyAttemptCaps(dailyAttemptCaps ?? "");
    if (!parsedCaps.ok) {
      setError(parsedCaps.error);
      return;
    }
    const body = buildCompareRequest({
      examAt: examAt ?? defaultExamAt(),
      dailyAttemptCap: dailyAttemptCap ?? String(DEFAULT_DAILY_ATTEMPTS),
      dailyAttemptCaps: dailyAttemptCaps ?? "",
      optimizer: optimizer ?? "greedy",
      deckIds: deckIds ?? [],
      personalizedModel: personalizedModel ?? false,
    });
    if (body === null) {
      setError("Choose a valid exam date and time.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await client.compareExamPolicies(body);
      setComparison(next);
      const nextSummary = summarizePolicyComparison(next.payload);
      setSummary(nextSummary);
      setLastRequest(body);
      setActivationMessage(null);
      const selectable = selectablePolicyRows(nextSummary);
      setSelectedPolicy((current) =>
        selectable.some((row) => row.policy === current)
          ? current
          : selectable[0]?.policy ?? "FULLY_OPTIMIZED",
      );
    } catch (caught) {
      setComparison(null);
      setSummary(null);
      setLastRequest(null);
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [
    client,
    dailyAttemptCap,
    dailyAttemptCaps,
    deckIds,
    examAt,
    optimizer,
    personalizedModel,
  ]);

  const activate = useCallback(async () => {
    if (lastRequest === null) {
      return;
    }
    setActivating(true);
    setError(null);
    setActivationMessage(null);
    try {
      const plan = await client.createExamPlanFromPolicy(
        buildPolicyPlanRequest(lastRequest, selectedPolicy),
      );
      setActivationMessage(
        `Activated ${POLICY_LABELS[selectedPolicy] ?? selectedPolicy} as the active plan.`,
      );
      onPlanActivated?.(plan);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setActivating(false);
    }
  }, [client, lastRequest, onPlanActivated, selectedPolicy]);

  const selectable = selectablePolicyRows(summary);

  return (
    <section
      className={styles.section}
      data-testid="policy-comparison-section"
      aria-label="Policy comparison"
    >
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>Policy comparison</h2>
          <p className={styles.subtitle}>
            The optimizer&apos;s four policies over the current library.
          </p>
        </div>
        <button
          type="button"
          className={styles.button}
          onClick={() => void compare()}
          disabled={busy}
        >
          {busy ? "Comparing…" : "Compare policies"}
        </button>
      </header>

      <p className={styles.caveat} role="note">
        Simulated and advisory. The comparison is recomputed from the current
        library on demand and never writes cards, due dates, or review logs.
      </p>

      <label className={styles.personalization}>
        <input
          type="checkbox"
          data-testid="comparison-personalized-model-toggle"
          checked={personalizedModel ?? false}
          onChange={(event) =>
            onPersonalizedModelChange?.(event.target.checked)
          }
        />
        <span>Use my review history to personalize this comparison</span>
      </label>

      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {comparison === null || summary === null ? (
        <p className={styles.empty}>
          No comparison yet. Choose Compare policies to evaluate all four
          policies; nothing is saved.
        </p>
      ) : (
        <div className={styles.result} data-testid="policy-comparison-result">
          <PersonalizationNotice
            summary={summarizeGradeModel(comparison.grade_model)}
          />

          {summary.primary !== null ? (
            <p className={styles.primary}>
              Primary <strong>E_D − E_B</strong> (fully optimized − regular
              FSRS): <strong>{formatSigned(summary.primary.difference)}</strong>
              {" · "}
              {formatUncertainty(
                summary.primary.standardError,
                summary.primary.ciLow,
                summary.primary.ciHigh,
              )}
            </p>
          ) : (
            <p className={styles.notice}>
              The primary comparison is unavailable for this run.
            </p>
          )}

          {summary.results.length > 0 ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Policy</th>
                  <th>Weighted recall</th>
                  <th>Attempts (used / allowed)</th>
                  <th>Evaluation time (used / allowed)</th>
                  <th>Uncertainty</th>
                </tr>
              </thead>
              <tbody>
                {summary.results.map((row) => (
                  <tr key={row.policy}>
                    <th scope="row">
                      {row.label}
                      <span className={styles.policyId}>{row.policy}</span>
                    </th>
                    <td>{row.weightedRecall.toFixed(3)}</td>
                    <td>
                      {formatAttempts(row.attemptsUsed, row.attemptsAllowed)}
                    </td>
                    <td>
                      {formatTimePair(
                        row.timeUsedSeconds,
                        row.timeAllowedSeconds,
                      )}
                    </td>
                    <td>
                      {formatUncertainty(
                        row.standardError,
                        row.ciLow,
                        row.ciHigh,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={styles.empty}>No policy results were returned.</p>
          )}

          <p className={styles.meta}>
            Time is the optimizer&apos;s evaluation time, not a study-time
            budget.
          </p>

          {summary.evaluationRollouts !== null &&
          summary.evaluationRollouts > 1 ? (
            <p className={styles.meta}>
              The daily schedule is the first evaluation rollout; attempts are
              averaged across rollouts.
            </p>
          ) : null}

          {comparison.warnings.length > 0 ? (
            <ul className={styles.warnings}>
              {comparison.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}

          <p className={styles.meta}>
            Run {comparison.run_id.slice(0, 8)} · snapshot{" "}
            {comparison.snapshot_fingerprint.slice(0, 8)} ·{" "}
            {comparison.primary_comparison}
          </p>

          {selectable.length > 0 && lastRequest !== null ? (
            <div className={styles.activate}>
              <label>
                <span>Strategy</span>
                <select
                  data-testid="policy-plan-select"
                  value={selectedPolicy}
                  onChange={(event) => setSelectedPolicy(event.target.value)}
                >
                  {selectable.map((row) => (
                    <option key={row.policy} value={row.policy}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={styles.button}
                data-testid="use-policy-as-plan"
                disabled={activating}
                onClick={() => void activate()}
              >
                {activating ? "Activating…" : "Use as active plan"}
              </button>
              {activationMessage !== null ? (
                <p className={styles.meta}>{activationMessage}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

import { type SessionItemOut } from "@fsrs-cards/api-client";

/** The typed attempt budget carried by an optimizer session summary. */
export interface OptimizerSessionBudgetView {
  plan_id: string | null;
  study_day: string;
  attempt_cap: number;
  attempts_used: number;
  remaining: number;
}

/**
 * The Study Mode budget line plus a compact preview of the pending optimizer
 * queue. Pending items are the session's planned items in ordinal order.
 */
export function SessionBudget({
  budget,
  items = null,
  limit = 4,
}: {
  budget: OptimizerSessionBudgetView | null | undefined;
  items?: readonly SessionItemOut[] | null;
  limit?: number;
}) {
  if (!budget) {
    return null;
  }
  const planned = (items ?? [])
    .filter((item) => item.status === "planned")
    .slice()
    .sort((left, right) => left.ordinal - right.ordinal)
    .slice(0, limit);

  return (
    <div
      data-testid="optimizer-session-budget"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        padding: "6px 8px",
        fontSize: 11,
        lineHeight: 1.35,
        color: "var(--text-muted)",
      }}
    >
      <p data-testid="optimizer-session-budget-count" style={{ margin: 0 }}>
        Attempts {budget.attempts_used} / {budget.attempt_cap} ·{" "}
        <span data-testid="optimizer-session-budget-remaining">
          {budget.remaining} left
        </span>
      </p>
      {planned.length > 0 ? (
        <ol
          data-testid="optimizer-session-queue"
          style={{
            margin: 0,
            paddingLeft: 16,
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          {planned.map((item) => (
            <li key={item.item_id}>
              {item.content.question || "Untitled card"}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

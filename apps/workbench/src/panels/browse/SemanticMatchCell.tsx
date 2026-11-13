import type { BrowserRowOut, RetrievalHitOut } from "@fsrs-cards/api-client";

import {
  formatSemanticMatch,
  semanticMatchTitle,
} from "../../shell/semanticMatch";
import { dueCellTone } from "./browseUtils";
import styles from "./BrowsePanel.module.css";

/** ` (12)` when a count is known, nothing while the counts request is in flight. */
export function countSuffix(count: number | undefined): string {
  return count === undefined ? "" : ` (${count})`;
}

/** The color class for a Due cell, following the card-state legend. */
export function dueCellClass(row: BrowserRowOut): string | undefined {
  switch (dueCellTone(row)) {
    case "due":
      return styles.dueCell;
    case "overdue":
      return styles.overdueDueCell;
    case "learning":
      return styles.learningDueCell;
    case "relearning":
      return styles.relearningDueCell;
    default:
      return undefined;
  }
}

/** 1-based semantic rank and cosine similarity per note, in hit order. */
export function semanticRankMap(
  hits: readonly RetrievalHitOut[],
): Map<string, { rank: number; score: number }> {
  const ranks = new Map<string, { rank: number; score: number }>();
  for (const hit of hits) {
    if (!ranks.has(hit.note_id)) {
      ranks.set(hit.note_id, {
        rank: ranks.size + 1,
        score: hit.score,
      });
    }
  }
  return ranks;
}

export function semanticMatchLabel(
  match: { rank: number; score: number } | undefined,
): string {
  return match ? formatSemanticMatch(match.rank, match.score) : "—";
}

export function SemanticMatchCell({
  match,
}: {
  match?: { rank: number; score: number };
}) {
  return (
    <span title={match ? semanticMatchTitle(match.score) : undefined}>
      {semanticMatchLabel(match)}
    </span>
  );
}

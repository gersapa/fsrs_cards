/** Shared formatting for semantic rank/similarity displays. */

export function formatSemanticMatch(rank: number, score: number): string {
  return `#${rank} · ${Math.max(0, Math.round(score * 100))}%`;
}

export function semanticMatchTitle(score: number): string {
  return `Semantic similarity ${score.toFixed(3)} (not a probability)`;
}

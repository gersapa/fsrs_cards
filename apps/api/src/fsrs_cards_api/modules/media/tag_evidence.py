"""Pure evidence ranking for media-tag suggestions.

The service gathers context; this module only turns signals into a short,
deterministic chip list. Tiers are deliberate: explicit, user-authored evidence
must outrank co-occurrence, and co-occurrence must outrank semantic guesses.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Mapping, Sequence

from fsrs_cards_api.shared.media_references import MediaMention

from .models import (
    MediaTagSuggestion,
    MediaTagSuggestionReason,
    MediaTagSuggestionTier,
)

DEFAULT_LIMIT = 8
SEMANTIC_ONLY_LIMIT = 2
SEMANTIC_SCORE_FLOOR = 0.10
SEMANTIC_MIN_SUPPORT = 2
SMALL_SEMANTIC_SET = 2
_TIER_ORDER: tuple[MediaTagSuggestionTier, ...] = (
    "named",
    "curated",
    "cooccurrence",
    "semantic",
)


def _tokens(text: str) -> tuple[str, ...]:
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", text)
    return tuple(
        token.casefold()
        for token in re.findall(r"[^\W_]+", spaced, re.UNICODE)
        if token
    )


def _normalized_tag(value: str) -> str:
    return " ".join(value.split()).casefold()


def tag_quality(tag: str, text: str) -> float:
    """How strongly a canonical tag appears in a short piece of text."""
    tag_tokens = _tokens(tag)
    text_tokens = _tokens(text)
    if not tag_tokens or not text_tokens:
        return 0.0
    width = len(tag_tokens)
    if any(
        text_tokens[index : index + width] == tag_tokens
        for index in range(len(text_tokens) - width + 1)
    ):
        return 1.0
    text_set = set(text_tokens)
    if all(token in text_set for token in tag_tokens):
        return 0.9
    coverage = sum(token in text_set for token in tag_tokens) / width
    if coverage >= 0.5:
        return 0.4 + 0.4 * coverage
    return 0.0


def _mention_quality(
    candidates: Sequence[str],
    mentions: Sequence[MediaMention],
    kinds: tuple[str, ...],
) -> dict[str, tuple[float, int, str | None]]:
    """Best quality, occurrence count, and source kind per candidate."""
    result: dict[str, tuple[float, int, str | None]] = {}
    for tag in candidates:
        best = 0.0
        count = 0
        source: str | None = None
        for mention in mentions:
            if mention.kind not in kinds:
                continue
            quality = tag_quality(tag, mention.text)
            if quality <= 0:
                continue
            count += 1
            if quality > best:
                best = quality
                source = mention.kind
        result[tag] = (best, count, source)
    return result


def _saturating(support: int) -> float:
    return support / (support + 1)


def suggest_media_tags(
    *,
    title: str,
    mentions: Sequence[MediaMention],
    note_tags: Sequence[str],
    cooccurrence: Mapping[str, int],
    candidate_counts: Mapping[str, int],
    semantic: Mapping[str, tuple[float, int]] | None = None,
    semantic_media_count: int = 0,
    semantic_limit: int = SEMANTIC_ONLY_LIMIT,
    excluded: Collection[str] = (),
    limit: int = DEFAULT_LIMIT,
) -> tuple[MediaTagSuggestion, ...]:
    """Rank active media tags using the precedence tiers."""
    if limit <= 0:
        return ()
    excluded_keys = {_normalized_tag(tag) for tag in excluded}
    candidates = [
        tag
        for tag in candidate_counts
        if _normalized_tag(tag) not in excluded_keys
    ]
    if not candidates:
        return ()

    title_quality = {tag: tag_quality(tag, title) for tag in candidates}
    alt_quality = _mention_quality(candidates, mentions, ("alt", "link"))
    nearby_quality = _mention_quality(candidates, mentions, ("nearby",))
    note_tag_counts: dict[str, int] = {}
    for tag in note_tags:
        key = _normalized_tag(tag)
        note_tag_counts[key] = note_tag_counts.get(key, 0) + 1
    semantic = semantic or {}

    grouped: dict[MediaTagSuggestionTier, list[MediaTagSuggestion]] = {
        tier: [] for tier in _TIER_ORDER
    }
    for tag in candidates:
        key = _normalized_tag(tag)
        alt_score, alt_count, alt_source = alt_quality.get(tag, (0.0, 0, None))
        near_score, near_count, _ = nearby_quality.get(tag, (0.0, 0, None))
        title_score = title_quality.get(tag, 0.0)
        note_tag_count = note_tag_counts.get(key, 0)

        if alt_score > 0 or title_score > 0:
            if alt_score >= title_score and alt_score > 0:
                score = alt_score
                reason: MediaTagSuggestionReason = (
                    "alt" if alt_source == "alt" else "link"
                )
                support = max(1, alt_count)
            else:
                score = title_score
                reason = "title"
                support = 1
            tier: MediaTagSuggestionTier = "named"
        elif note_tag_count > 0 or near_score > 0:
            if note_tag_count > 0:
                score = 1.0
                reason = "note_tag"
                support = note_tag_count
            else:
                score = near_score
                reason = "nearby"
                support = max(1, near_count)
            tier = "curated"
        else:
            support_count = cooccurrence.get(tag, 0)
            if support_count > 0:
                score = _saturating(support_count)
                reason = "cooccurrence"
                support = support_count
                tier = "cooccurrence"
            else:
                semantic_score, semantic_support = semantic.get(tag, (0.0, 0))
                allowed_support = (
                    semantic_support >= SEMANTIC_MIN_SUPPORT
                    or semantic_media_count <= SMALL_SEMANTIC_SET
                )
                if (
                    semantic_score < SEMANTIC_SCORE_FLOOR
                    or semantic_support <= 0
                    or not allowed_support
                ):
                    continue
                score = semantic_score
                reason = "similar_notes"
                support = semantic_support
                tier = "semantic"

        grouped[tier].append(
            MediaTagSuggestion(
                tag=tag,
                score=round(min(1.0, max(0.0, score)), 3),
                support=support,
                tier=tier,
                reason=reason,
            )
        )

    def order(items: Sequence[MediaTagSuggestion]) -> list[MediaTagSuggestion]:
        return sorted(
            items,
            key=lambda item: (
                -item.score,
                -item.support,
                -candidate_counts.get(item.tag, 0),
                item.tag,
            ),
        )

    selected = (
        order(grouped["named"])
        + order(grouped["curated"])
        + order(grouped["cooccurrence"])
    )[:limit]
    remaining = limit - len(selected)
    if remaining > 0 and semantic_limit > 0:
        selected.extend(
            order(grouped["semantic"])[: min(semantic_limit, remaining)]
        )
    return tuple(selected)

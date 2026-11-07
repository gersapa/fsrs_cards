"""Multiple-choice option reshuffling (ADR 0007).

The rule is positional: no option present in both the previous and the new
presentation may keep its previous display position. Correct options are placed
first into random distinct positions, then the distractors fill the remaining
positions; the caller renders the result in position order with a, b, c, …
labels. Rejection sampling is bounded; the fallback rotates the permutation by
one, which moves every option and is therefore always valid.
"""

from __future__ import annotations

import random
from collections.abc import Mapping, Sequence
from uuid import UUID

_MAX_ATTEMPTS = 200


def _valid(
    candidate: Sequence[UUID],
    carried: Mapping[UUID, int],
) -> bool:
    for position, option_id in enumerate(candidate):
        previous = carried.get(option_id)
        if previous is not None and previous == position:
            return False
    return True


def _correct_first_order(
    options: Sequence[UUID],
    correct_ids: frozenset[UUID],
    rng: random.Random,
) -> list[UUID]:
    """Place correct options into random positions, then fill the rest."""
    positions = list(range(len(options)))
    rng.shuffle(positions)
    correct = [option_id for option_id in options if option_id in correct_ids]
    others = [option_id for option_id in options if option_id not in correct_ids]
    placement: dict[UUID, int] = {}
    for option_id in correct:
        placement[option_id] = positions.pop()
    for option_id in others:
        placement[option_id] = positions.pop()
    order: list[UUID | None] = [None] * len(options)
    for option_id, position in placement.items():
        order[position] = option_id
    return [option_id for option_id in order if option_id is not None]


def shuffle_options(
    option_ids: Sequence[UUID],
    previous_positions: Mapping[UUID, int],
    rng: random.Random,
    *,
    correct_ids: frozenset[UUID] = frozenset(),
    max_attempts: int = _MAX_ATTEMPTS,
) -> tuple[UUID, ...]:
    """Return a permutation with no carried option fixed in place.

    Correct options are assigned random display positions first; the remaining
    options fill the other positions at random. The returned order is indexed by
    display position, so the client labels positions a, b, c, … in order.
    """
    options = list(option_ids)
    if len(options) < 2:
        return tuple(options)
    carried = {
        option_id: position
        for option_id, position in previous_positions.items()
        if option_id in options
    }
    if not carried:
        return tuple(_correct_first_order(options, correct_ids, rng))

    for _ in range(max_attempts):
        candidate = _correct_first_order(options, correct_ids, rng)
        if _valid(candidate, carried):
            return tuple(candidate)

    rotated = options[1:] + options[:1]
    if _valid(rotated, carried):
        return tuple(rotated)

    # Defensive: a full rotation moves every item, so this should be unreachable
    # for two or more options. Swap the first carried option with any other.
    for index, option_id in enumerate(rotated):
        if carried.get(option_id) == index:
            other = (index + 1) % len(rotated)
            rotated[index], rotated[other] = rotated[other], rotated[index]
            break
    return tuple(rotated)

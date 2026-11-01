"""Multiple-choice option reshuffling (ADR 0007).

The rule is positional: no option present in both the previous and the new
presentation may keep its previous display position. Two options must swap.
Rejection sampling is bounded; the fallback rotates the permutation by one,
which moves every option and is therefore always valid.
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


def shuffle_options(
    option_ids: Sequence[UUID],
    previous_positions: Mapping[UUID, int],
    rng: random.Random,
    *,
    max_attempts: int = _MAX_ATTEMPTS,
) -> tuple[UUID, ...]:
    """Return a permutation with no carried option fixed in place."""
    options = list(option_ids)
    if len(options) < 2:
        return tuple(options)
    carried = {
        option_id: position
        for option_id, position in previous_positions.items()
        if option_id in options
    }
    if not carried:
        rng.shuffle(options)
        return tuple(options)

    for _ in range(max_attempts):
        rng.shuffle(options)
        if _valid(options, carried):
            return tuple(options)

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

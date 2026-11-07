"""Presentation reshuffle property tests (ADR 0007)."""

from __future__ import annotations

import random
from uuid import UUID

import pytest

from fsrs_cards_api.modules.reviews.shuffle import shuffle_options


def _ids(count: int) -> list[UUID]:
    return [UUID(int=100 + index) for index in range(count)]


def test_two_options_always_swap() -> None:
    options = _ids(2)
    previous = {options[0]: 0, options[1]: 1}
    for seed in range(50):
        result = shuffle_options(options, previous, random.Random(seed))
        assert result == (options[1], options[0])


@pytest.mark.parametrize("count", [2, 3, 4, 5, 6, 7, 8])
def test_no_carried_option_keeps_its_position(count: int) -> None:
    options = _ids(count)
    previous = {option: index for index, option in enumerate(options)}
    for seed in range(200):
        result = shuffle_options(options, previous, random.Random(seed))
        assert sorted(result) == sorted(options)
        for index, option in enumerate(result):
            assert previous[option] != index


def test_added_and_removed_options_only_constrain_carried() -> None:
    options = _ids(4)
    current = [options[0], options[1], options[2], UUID(int=999)]
    previous = {
        options[0]: 0,
        options[1]: 1,
        options[2]: 2,
        options[3]: 3,  # removed from the current set
    }
    for seed in range(100):
        result = shuffle_options(current, previous, random.Random(seed))
        assert sorted(result) == sorted(current)
        for index, option in enumerate(result):
            if option in (options[0], options[1], options[2]):
                assert previous[option] != index


def test_same_seed_replays_the_same_order() -> None:
    options = _ids(5)
    previous = {option: index for index, option in enumerate(options)}
    first = shuffle_options(options, previous, random.Random(77))
    second = shuffle_options(options, previous, random.Random(77))
    assert first == second


def test_first_presentation_is_a_permutation() -> None:
    options = _ids(5)
    result = shuffle_options(options, {}, random.Random(3))
    assert sorted(result) == sorted(options)


def test_correct_first_placement_moves_the_correct_answers() -> None:
    options = _ids(5)
    correct = frozenset({options[1], options[3]})
    patterns: set[tuple[int, ...]] = set()
    for seed in range(100):
        result = shuffle_options(
            options,
            {},
            random.Random(seed),
            correct_ids=correct,
        )
        assert sorted(result) == sorted(options)
        patterns.add(tuple(index for index, option in enumerate(result) if option in correct))
    # The correct answers may land anywhere; they are not pinned to the front.
    assert len(patterns) > 1
    assert patterns != {(0, 1)}


@pytest.mark.parametrize("count", [3, 4, 5, 6, 7, 8])
def test_correct_first_placement_still_avoids_fixed_points(count: int) -> None:
    options = _ids(count)
    previous = {option: index for index, option in enumerate(options)}
    correct = frozenset(options[:2])
    for seed in range(100):
        result = shuffle_options(
            options,
            previous,
            random.Random(seed),
            correct_ids=correct,
        )
        assert sorted(result) == sorted(options)
        for index, option in enumerate(result):
            assert previous[option] != index

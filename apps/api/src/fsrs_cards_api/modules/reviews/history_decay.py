"""Resolve the FSRS decay in effect for a review log.

A preset edit bumps its version without changing the FSRS weights; optimize
records are the only weight history. The helpers here answer one question for
history and curve reads: which negative decay governed a log written at a
given preset version? They contain no FSRS math.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence

from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.defaults import FSRS_DEFAULT_DECAY
from fsrs_core.kernel.ids import PresetId

from fsrs_cards_api.modules.content.models import PresetOptimization


def decay_for_preset(parameters: Sequence[float] | None) -> float:
    """The preset's negative FSRS-6 decay, with the default as a fallback."""

    if parameters:
        decay = -float(parameters[-1])
        if math.isfinite(decay) and decay < 0:
            return decay
    return -FSRS_DEFAULT_DECAY


def decay_for_history_version(
    *,
    current_parameters: Sequence[float],
    current_version: int,
    optimizations: Sequence[PresetOptimization],
    version: int,
) -> float:
    """The decay (w20) in effect when a log written at ``version`` was recorded.

    Preset edits bump the version without changing the FSRS weights, and
    optimize records are the only weight history. The current weights apply at
    and after the current version, while older logs resolve through the
    recorded chain, which is ordered oldest first.
    """

    if version >= current_version or not optimizations:
        return decay_for_preset(current_parameters)
    previous: PresetOptimization | None = None
    for record in optimizations:
        if version >= record.preset_version_after:
            previous = record
        elif version >= record.preset_version_before:
            return decay_for_preset(record.previous_parameters)
        else:
            break
    if previous is not None:
        return decay_for_preset(previous.parameters)
    return decay_for_preset(optimizations[0].previous_parameters)


def decay_resolver(
    presets: Mapping[PresetId, SchedulingPreset],
    optimizations: Mapping[PresetId, Sequence[PresetOptimization]],
) -> Callable[[ReviewLog], float]:
    """A per-log decay resolver over the loaded presets and their optimizations."""

    def decay_for(log: ReviewLog) -> float:
        preset = presets.get(log.preset_id)
        if preset is None:
            return -FSRS_DEFAULT_DECAY
        return decay_for_history_version(
            current_parameters=preset.scheduler.parameters,
            current_version=preset.version,
            optimizations=optimizations.get(preset.id, ()),
            version=log.preset_version,
        )

    return decay_for

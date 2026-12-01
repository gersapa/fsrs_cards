"""Build the FSRS-6 preset used by one simulation."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from uuid import UUID

from revision_planner import PresetConfig
from revision_planner.fsrs_adapter import default_fsrs6_preset

from fsrs_cards_api.infrastructure.exam_optimizer.config import parse_steps

SYNTHETIC_PRESET_ID = str(UUID(int=90))


def _target(value: object) -> float:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        raise ValueError("FSRS scheduling target must be above 0% and below 100%.")
    target = float(value) / 100
    if not 0 < target < 1:
        raise ValueError("FSRS scheduling target must be above 0% and below 100%.")
    return target


def synthetic_preset(config: Mapping[str, object]) -> PresetConfig:
    """The FSRS2000 preset: engine defaults plus the scenario's target and steps."""
    return default_fsrs6_preset(
        SYNTHETIC_PRESET_ID,
        desired_retention=_target(config["retention"]),
        learning_steps_seconds=parse_steps(config["learning"]),
        relearning_steps_seconds=parse_steps(config["relearning"]),
    )


def apply_preset_overrides(
    presets: Mapping[str, PresetConfig], config: Mapping[str, object]
) -> dict[str, PresetConfig]:
    """Apply the pane's global retention and step overrides to every profile preset.

    The 21 FSRS parameters, maximum interval, fuzzing, and version stay per
    preset. Per-card and per-deck retention overrides still win inside the
    planner, matching the app's retention chain.
    """
    target = _target(config["retention"])
    learning = parse_steps(config["learning"])
    relearning = parse_steps(config["relearning"])
    return {
        preset_id: replace(
            preset,
            desired_retention=target,
            learning_steps_seconds=learning,
            relearning_steps_seconds=relearning,
        )
        for preset_id, preset in presets.items()
    }


__all__ = [
    "SYNTHETIC_PRESET_ID",
    "apply_preset_overrides",
    "synthetic_preset",
]

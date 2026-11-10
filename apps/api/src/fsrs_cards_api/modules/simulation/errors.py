"""Simulation domain errors."""

from __future__ import annotations


class SimulationError(Exception):
    """Base class for application-level simulation failures."""


class SimulationRequestTooLarge(SimulationError):
    """The requested forecast would materialize more work than the CPU bound."""


__all__ = ["SimulationError", "SimulationRequestTooLarge"]

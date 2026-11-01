"""Planning module errors."""

from __future__ import annotations


class PlanningError(Exception):
    """Base class for app-level planning failures."""


class PlanRequestInvalid(PlanningError, ValueError):
    """The app could not build a valid plan request."""


class PlanStaleResolutionInvalid(PlanningError, ValueError):
    """Unknown or disallowed stale resolution."""


class PlanAccessDenied(PlanningError):
    """The plan belongs to another user."""

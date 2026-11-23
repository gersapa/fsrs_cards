"""Session-module errors."""

from __future__ import annotations


class SessionError(Exception):
    """Base class for session failures."""


class SessionNotFound(SessionError, LookupError):
    def __init__(self, session_id: object) -> None:
        super().__init__(f"Session not found: {session_id}")
        self.session_id = session_id


class SessionNotDeleted(SessionError):
    def __init__(self, session_id: object) -> None:
        super().__init__(f"Session is not in the recycle bin: {session_id}")
        self.session_id = session_id


class SessionItemNotFound(SessionError, LookupError):
    def __init__(self, item_id: object) -> None:
        super().__init__(f"Session item not found: {item_id}")
        self.item_id = item_id


class NoActiveSession(SessionError):
    def __init__(self) -> None:
        super().__init__("There is no active review session")


class SessionNotActive(SessionError):
    def __init__(self, status: str) -> None:
        super().__init__(f"Session is not active (status: {status})")
        self.status = status


class SessionItemNotPlanned(SessionError):
    def __init__(self, item_id: object) -> None:
        super().__init__(f"Session item is not planned: {item_id}")
        self.item_id = item_id


class EmptySessionScope(SessionError, ValueError):
    def __init__(self) -> None:
        super().__init__("No due cards match this session scope")


class EmptyAheadHorizon(SessionError, ValueError):
    def __init__(self) -> None:
        super().__init__("No review cards fall inside the ahead horizon")


class ScheduledAheadNotAllowed(SessionError):
    def __init__(self) -> None:
        super().__init__("Ahead review is not enabled for this session")


class OptimizerBudgetExhausted(SessionError):
    def __init__(self) -> None:
        super().__init__("Today's optimizer attempt budget is used")


class OptimizerSessionExpired(SessionError):
    def __init__(self) -> None:
        super().__init__("The optimizer session's plan day has ended")


class InvalidScope(SessionError, ValueError):
    """The scope payload is invalid."""


class InvalidSessionSettings(SessionError, ValueError):
    """Session settings are invalid."""


class SessionConflict(SessionError):
    """Another session became active concurrently or an item was already reviewed."""

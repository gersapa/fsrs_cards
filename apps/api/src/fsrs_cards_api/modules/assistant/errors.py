"""Assistant proposal domain errors."""

from __future__ import annotations

from uuid import UUID


class AssistantError(Exception):
    """Base class for assistant proposal failures."""


class ProposalNotFound(AssistantError):
    def __init__(self, batch_id: UUID) -> None:
        super().__init__(f"proposal batch {batch_id} was not found")


class ProposalConflict(AssistantError):
    """The batch cannot be applied because its state or targets changed."""


class UnsupportedProposalKind(AssistantError):
    def __init__(self, kind: str) -> None:
        super().__init__(f"proposal kind {kind!r} is not supported yet")


class ProposalLimitExceeded(AssistantError):
    def __init__(self, message: str) -> None:
        super().__init__(message)


class ProposalRateLimited(AssistantError):
    """Too many proposal batches were created in the recent window."""

    def __init__(self, per_hour: int) -> None:
        super().__init__(
            f"at most {per_hour} proposal batches may be created per hour; "
            "wait before creating more"
        )
        self.per_hour = per_hour


class SelectionEmpty(AssistantError):
    pass


class AutomationTokenNotFound(AssistantError):
    def __init__(self, token_id: UUID) -> None:
        super().__init__(f"automation token {token_id} was not found")


class AutomationTokenLimit(AssistantError):
    pass


class AutomationTokenScopeError(AssistantError):
    pass


class InsufficientScope(AssistantError):
    def __init__(self, scope: str) -> None:
        super().__init__(f"this token does not grant the {scope!r} scope")


class BridgeRateLimited(AssistantError):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__("the automation token is making too many requests")
        self.retry_after_seconds = retry_after_seconds

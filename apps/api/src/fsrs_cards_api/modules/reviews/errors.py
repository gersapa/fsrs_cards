"""Presentation-module errors."""

from __future__ import annotations


class PresentationError(Exception):
    """Base class for multiple-choice presentation failures."""


class PresentationNotFound(PresentationError, LookupError):
    def __init__(self, presentation_id: object) -> None:
        super().__init__(f"Presentation not found: {presentation_id}")
        self.presentation_id = presentation_id


class PresentationStale(PresentationError):
    def __init__(self) -> None:
        super().__init__("The note's options changed after this card was served")


class PresentationNotAnswered(PresentationError):
    def __init__(self) -> None:
        super().__init__("Answer the multiple-choice presentation before rating the card")


class PresentationConflict(PresentationError):
    def __init__(self, message: str = "The presentation is already linked") -> None:
        super().__init__(message)


class NotMultipleChoice(PresentationError, ValueError):
    def __init__(self) -> None:
        super().__init__("Only multiple-choice cards are served through presentations")


class InvalidPresentationOption(PresentationError, ValueError):
    def __init__(
        self,
        message: str = "The selected option is not part of this presentation",
    ) -> None:
        super().__init__(message)


class CramAlreadyGraded(Exception):
    """The card already has a review log in this study day; a Cram grade is practice."""


class ReviewUndoError(Exception):
    """Base class for review-undo failures."""


class ReviewNotFound(ReviewUndoError, LookupError):
    def __init__(self, log_id: object) -> None:
        super().__init__(f"Review not found: {log_id}")
        self.log_id = log_id


class ReviewNotLatest(ReviewUndoError):
    def __init__(self) -> None:
        super().__init__("Only the latest review of a card can be undone")


class ReviewUndoUnavailable(ReviewUndoError):
    def __init__(self) -> None:
        super().__init__("This review can no longer be undone")


class ReviewUndoConflict(ReviewUndoError):
    def __init__(self, message: str = "The card changed since this review") -> None:
        super().__init__(message)


class ReviewUndoSessionClosed(ReviewUndoError):
    def __init__(self, message: str = "The session is closed; undo is unavailable") -> None:
        super().__init__(message)

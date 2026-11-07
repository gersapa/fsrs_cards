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

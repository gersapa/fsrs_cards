"""Content domain errors.

They map to the API error envelope in ``shared/errors.py``. Storage and ORM
exceptions never escape the adapters.
"""

from __future__ import annotations


class ContentError(Exception):
    """Base class for content-module failures."""


class NoteTypeNotFound(ContentError, LookupError):
    def __init__(self, key: str) -> None:
        super().__init__(f"Note type not found: {key}")
        self.key = key


class NoteTypeInUse(ContentError, ValueError):
    def __init__(self, note_type_id: object, note_count: int) -> None:
        super().__init__(
            f"Note type {note_type_id} is still used by {note_count} note(s)"
        )
        self.note_type_id = note_type_id
        self.note_count = note_count


class DuplicateNoteType(ContentError, ValueError):
    def __init__(self, name: str) -> None:
        super().__init__(
            f"A visible note type named {name!r} already exists; "
            "rename or delete it first"
        )
        self.name = name


class ReservedNoteTypeName(ContentError, ValueError):
    """A hidden note type still keeps the requested name."""

    def __init__(
        self,
        name: str,
        *,
        deleted_notes: int,
        builtin: bool,
    ) -> None:
        if builtin:
            owner = "a hidden default note type"
        elif deleted_notes:
            owner = (
                "a deleted note type kept for "
                f"{deleted_notes} deleted note(s)' review history"
            )
        else:
            owner = "a deleted note type kept for review history"
        super().__init__(
            f"The name {name!r} is kept by {owner}; "
            "choose another name or reuse it explicitly"
        )
        self.name = name


class InvalidNoteType(ContentError, ValueError):
    """A note type name or option value is invalid."""


class DeckNotFound(ContentError, LookupError):
    def __init__(self, deck_id: object) -> None:
        super().__init__(f"Deck not found: {deck_id}")
        self.deck_id = deck_id


class NoteNotFound(ContentError, LookupError):
    def __init__(self, note_id: object) -> None:
        super().__init__(f"Note not found: {note_id}")
        self.note_id = note_id


class CardDefinitionNotFound(ContentError, LookupError):
    def __init__(self, card_definition_id: object) -> None:
        super().__init__(f"Card not found: {card_definition_id}")
        self.card_definition_id = card_definition_id


class CardSuspended(ContentError, ValueError):
    def __init__(self, card_id: object) -> None:
        super().__init__(f"Card is suspended: {card_id}")
        self.card_id = card_id


class GroupNotFound(ContentError, LookupError):
    def __init__(self, group_id: object) -> None:
        super().__init__(f"Group not found: {group_id}")
        self.group_id = group_id


class WeightProfileNotFound(ContentError, LookupError):
    def __init__(self, profile_id: object) -> None:
        super().__init__(f"Weight profile not found: {profile_id}")
        self.profile_id = profile_id


class InvalidNote(ContentError, ValueError):
    """Note fields or options violate the note type."""


class InvalidDeck(ContentError, ValueError):
    """Deck name, parent, or retention value is invalid."""


class DeckHasChildren(ContentError, ValueError):
    def __init__(self, deck_id: object) -> None:
        super().__init__(f"Deck {deck_id} still has subdecks")


class DeckHasNotes(ContentError, ValueError):
    def __init__(self, deck_id: object) -> None:
        super().__init__(f"Deck {deck_id} still has notes")


class PresetReferencedByDeck(ContentError, ValueError):
    def __init__(self, preset_id: object) -> None:
        super().__init__(f"Preset {preset_id} is selected by a deck")
        self.preset_id = preset_id


class DuplicateName(ContentError, ValueError):
    def __init__(self, kind: str, name: str) -> None:
        super().__init__(f"A {kind} named {name!r} already exists")


class InvalidImportance(ContentError, ValueError):
    """An importance tier or ordering value is outside its supported range."""

    def __init__(self, detail: object = "importance tier must be between 1 and 3") -> None:
        super().__init__(str(detail))


class InvalidImportanceLabels(ContentError, ValueError):
    """Importance labels must cover a/b/c and keep values ordered a > b > c."""

    def __init__(
        self,
        detail: str = (
            "Importance labels must provide exactly one label for each of "
            "tiers a, b, and c with values ordered a > b > c"
        ),
    ) -> None:
        super().__init__(detail)


# Deprecated aliases kept so the shared error mapping and the not-yet-migrated
# import/export modules keep importing while the priority contract is retired.
InvalidPriority = InvalidImportance
InvalidPriorityLabels = InvalidImportanceLabels


class InvalidGroup(ContentError, ValueError):
    """Group kind, filter JSON, or members are invalid."""


class InvalidWeightProfile(ContentError, ValueError):
    """Weight profile name or weights are invalid."""


class InvalidCardAction(ContentError, ValueError):
    """A card action is not valid for the card's current state."""


class InvalidSettings(ContentError, ValueError):
    """A user setting value is outside its supported range."""


class InvalidSearch(ContentError, ValueError):
    """A card-browser search expression is malformed."""


class ContentEditConflict(ContentError, ValueError):
    """A note changed after a field rewrite proposal was created."""

    def __init__(self, note_id: object) -> None:
        super().__init__(
            f"Note {note_id} changed after the rewrite proposal was created"
        )
        self.note_id = note_id


class TagChangeConflict(ContentError, ValueError):
    """A note's tags changed after a tag proposal was applied."""

    def __init__(self, note_id: object) -> None:
        super().__init__(f"Note {note_id} changed after the tag batch was applied")
        self.note_id = note_id

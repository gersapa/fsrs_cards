"""Folder name validation for the documents module."""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.documents.errors import InvalidDocumentFolder
from fsrs_cards_api.modules.documents.models import validate_folder_name


def test_folder_name_is_trimmed() -> None:
    assert validate_folder_name("  Step 1  ") == "Step 1"


@pytest.mark.parametrize("value", ["", "   ", "x" * 201])
def test_invalid_folder_names_are_rejected(value: str) -> None:
    with pytest.raises(InvalidDocumentFolder):
        validate_folder_name(value)

"""Email normalization."""

from fsrs_cards_api.infrastructure.identity.users import normalize_email


def test_normalizes_case_and_whitespace() -> None:
    assert normalize_email("  User@Example.COM ") == "user@example.com"
    assert normalize_email("user@example.com") == "user@example.com"

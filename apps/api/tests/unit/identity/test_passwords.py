"""Argon2 password hashing and strength checks."""

from __future__ import annotations

import pytest

from fsrs_cards_api.infrastructure.identity.passwords import (
    dummy_password_hash,
    hash_password,
    needs_rehash,
    validate_password_strength,
    verify_password,
)


def test_hash_and_verify() -> None:
    hashed = hash_password("correct horse battery staple")
    assert hashed != "correct horse battery staple"
    assert hashed.startswith("$argon2id$")
    assert verify_password("correct horse battery staple", hashed)
    assert not verify_password("wrong password", hashed)


def test_malformed_hash_is_rejected() -> None:
    assert not verify_password("password", "not-a-hash")
    assert needs_rehash("not-a-hash")


def test_dummy_hash_is_stable_and_verifiable_shape() -> None:
    first = dummy_password_hash()
    assert first == dummy_password_hash()
    assert first.startswith("$argon2id$")


def test_password_strength_limits() -> None:
    validate_password_strength("x" * 12, 12)
    with pytest.raises(ValueError):
        validate_password_strength("x" * 11, 12)
    with pytest.raises(ValueError):
        validate_password_strength("x" * 1025, 12)


def test_needs_rehash_for_current_hash() -> None:
    assert needs_rehash(hash_password("password-123456")) is False

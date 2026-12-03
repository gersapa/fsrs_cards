"""Unit tests for the custom words text file."""

from __future__ import annotations

from pathlib import Path

from fsrs_cards_api.infrastructure.pronunciation.custom_words import (
    FileCustomWords,
)


def test_upsert_creates_a_readable_file(tmp_path: Path) -> None:
    path = tmp_path / "custom-words.txt"
    store = FileCustomWords(path)

    entry = store.upsert("thiazide", "ˈθaɪəˌzaɪd")

    assert entry.ipa == "ˈθaɪə zˌaɪd"
    assert store.entries() == (entry,)
    text = path.read_text(encoding="utf-8")
    assert "thiazide\tˈθaɪə zˌaɪd" in text
    assert text.startswith("# Custom pronunciations:")


def test_upsert_preserves_comments_and_replaces_duplicates(
    tmp_path: Path,
) -> None:
    path = tmp_path / "custom-words.txt"
    path.write_text(
        "# keep me\n"
        "thiazide\tˈθaɪəˌzaɪd\n"
        "thiazide\told\n"
        "hypoxemia\tˌhaɪpɒk ˈsiːmiə\n",
        encoding="utf-8",
    )
    store = FileCustomWords(path)

    store.upsert("thiazide", "ˈθaɪə zˌaɪd")

    lines = path.read_text(encoding="utf-8").splitlines()
    assert lines[0] == "# keep me"
    assert lines.count("thiazide\tˈθaɪə zˌaɪd") == 1
    assert lines[-1] == "hypoxemia\tˌhaɪpɒk ˈsiːmiə"
    assert [entry.word for entry in store.entries()] == [
        "thiazide",
        "hypoxemia",
    ]


def test_delete_removes_only_the_matching_word(tmp_path: Path) -> None:
    path = tmp_path / "custom-words.txt"
    path.write_text(
        "# keep me\n"
        "thiazide\tˈθaɪə zˌaɪd\n"
        "hypoxemia\tˌhaɪpɒk ˈsiːmiə\n",
        encoding="utf-8",
    )
    store = FileCustomWords(path)

    assert store.delete("Thiazide") is True
    assert store.delete("missing") is False

    text = path.read_text(encoding="utf-8")
    assert "thiazide" not in text
    assert "hypoxemia" in text
    assert text.startswith("# keep me")


def test_entries_reload_after_an_external_edit(tmp_path: Path) -> None:
    path = tmp_path / "custom-words.txt"
    path.write_text("thiazide\tˈθaɪə zˌaɪd\n", encoding="utf-8")
    store = FileCustomWords(path)
    assert [entry.word for entry in store.entries()] == ["thiazide"]

    path.write_text(
        "thiazide\tˈθaɪə zˌaɪd\nhypoxemia\tˌhaɪpɒk ˈsiːmiə\n",
        encoding="utf-8",
    )

    assert [entry.word for entry in store.entries()] == [
        "thiazide",
        "hypoxemia",
    ]

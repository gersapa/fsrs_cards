"""File-backed custom pronunciation words.

The file is intentionally plain text: one ``word<TAB>IPA`` line per term, with
``#`` comments allowed. It lives beside the installed voice folders and is
shared by every desktop profile, just like the voice itself. Writes preserve
comments and unrelated lines and replace the file atomically.
"""

from __future__ import annotations

import logging
import os
import tempfile
import threading
from pathlib import Path

from fsrs_cards_api.modules.pronunciation.custom_words import (
    format_custom_word,
    normalize_custom_word,
    parse_custom_words,
)
from fsrs_cards_api.modules.pronunciation.models import CustomWord

logger = logging.getLogger(__name__)

CUSTOM_WORDS_FILE = "custom-words.txt"

_HEADER = (
    "# Custom pronunciations: word<TAB>IPA\n"
    "# Spaces inside the IPA separate stressed syllables; the app adds them\n"
    "# automatically when the IPA has none.\n"
)


class FileCustomWords:
    """Read and update ``custom-words.txt`` without a database."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._signature: tuple[int, int] | None = None
        self._entries: tuple[CustomWord, ...] = ()
        self._loaded = False

    def entries(self) -> tuple[CustomWord, ...]:
        with self._lock:
            self._reload_if_changed()
            return self._entries

    def upsert(self, word: str, ipa: str) -> CustomWord:
        entry = normalize_custom_word(word, ipa)
        with self._lock:
            lines = self._read_lines()
            target = entry.word.casefold()
            replacement = format_custom_word(entry)
            inserted = False
            updated: list[str] = []
            for line in lines:
                parsed = _word_from_line(line)
                if parsed is not None and parsed.casefold() == target:
                    if not inserted:
                        updated.append(replacement)
                        inserted = True
                    continue
                updated.append(line)
            if not inserted:
                updated.append(replacement)
            self._write_lines(updated)
            self._entries = parse_custom_words("\n".join(updated))
            self._signature = None
            self._loaded = True
            return entry

    def delete(self, word: str) -> bool:
        normalized = " ".join(word.split())
        if not normalized:
            return False
        target = normalized.casefold()
        with self._lock:
            lines = self._read_lines()
            updated: list[str] = []
            removed = False
            for line in lines:
                parsed = _word_from_line(line)
                if parsed is not None and parsed.casefold() == target:
                    removed = True
                    continue
                updated.append(line)
            if not removed:
                return False
            self._write_lines(updated)
            self._entries = parse_custom_words("\n".join(updated))
            self._signature = None
            self._loaded = True
            return True

    def _reload_if_changed(self) -> None:
        try:
            stat = self._path.stat()
            signature = (stat.st_mtime_ns, stat.st_size)
        except FileNotFoundError:
            signature = None
        except OSError as exc:
            logger.debug("Could not stat custom pronunciation words: %s", exc)
            signature = None
        if self._loaded and signature == self._signature:
            return

        if signature is None:
            self._entries = ()
            self._signature = None
            self._loaded = True
            return
        try:
            text = self._path.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeError) as exc:
            logger.warning("Could not read custom pronunciation words: %s", exc)
            self._entries = ()
            self._signature = None
            self._loaded = True
            return
        self._entries = parse_custom_words(text)
        self._signature = signature
        self._loaded = True

    def _read_lines(self) -> list[str]:
        try:
            text = self._path.read_text(encoding="utf-8-sig")
        except FileNotFoundError:
            return _HEADER.splitlines()
        except (OSError, UnicodeError) as exc:
            raise OSError("Could not read the custom words file.") from exc
        return text.splitlines()

    def _write_lines(self, lines: list[str]) -> None:
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            handle, temporary = tempfile.mkstemp(
                dir=self._path.parent,
                prefix=".custom-words-",
                suffix=".tmp",
            )
            try:
                with os.fdopen(
                    handle,
                    "w",
                    encoding="utf-8",
                    newline="\n",
                ) as stream:
                    stream.write("\n".join(lines))
                    if lines:
                        stream.write("\n")
                os.replace(temporary, self._path)
            except BaseException:
                try:
                    os.unlink(temporary)
                except OSError:
                    pass
                raise
        except OSError as exc:
            raise OSError("Could not write the custom words file.") from exc


def _word_from_line(line: str) -> str | None:
    stripped = line.strip()
    if not stripped or stripped.startswith("#"):
        return None
    if "\t" in stripped:
        word, _ipa = stripped.split("\t", 1)
    elif "=" in stripped:
        word, _ipa = stripped.split("=", 1)
    else:
        return None
    normalized = " ".join(word.split())
    return normalized or None

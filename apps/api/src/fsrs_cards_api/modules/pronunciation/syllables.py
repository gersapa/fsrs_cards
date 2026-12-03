"""Automatic syllable spacing for custom IPA pronunciations.

Piper receives custom pronunciations inside ``[[...]]``. A space inside that
block starts a new word and is what separates stressed syllables clearly; it is
not a mere typographic marker. This module inserts those spaces before stressed
syllables, using a maximum-onset split for the consonants between two nuclei.

Only the stress boundaries matter here. Splitting every syllable would make the
voice choppy, while leaving ``ˈθaɪəˌzaɪd`` unsplit makes Piper pronounce
``thiazide`` like the default (wrong) phonemes. The accepted form is
``ˈθaɪə zˌaɪd``: the secondary stress moves behind the onset consonant of the
separated syllable.
"""

from __future__ import annotations

import unicodedata

_STRESS_MARKS = {"ˈ", "ˌ"}  # primary, secondary
_PRIMARY_STRESS = "ˈ"
_SECONDARY_STRESS = "ˌ"

# Each vowel letter is a nucleus. Diphthongs do not need to be grouped for a
# stress-boundary split: the stress mark precedes the first vowel of its
# syllable, and the nearest vowel before it is still in the previous syllable.
_VOWELS = frozenset("aeiouyæɑɒɔəɛɜɪʊʌɐɞɘɵɤɨɯøœɚɝ")

# Combining marks and modifier letters stay attached to the phoneme they
# modify: tʰ, kʷ, n̩, ã, iː.
_MODIFIERS = frozenset("ʰʷʲˠˤ˞ˑː˥˦˧˨˩")

# A syllabic consonant (n̩, l̩) is a nucleus in its own right.
_SYLLABIC = "̩"

# English onsets that can start a syllable. The check is deliberately small:
# a wrong split only adds a word boundary, but keeping an impossible cluster
# as an onset makes the boundary fall in the wrong place.
_LEGAL_ONSETS = frozenset(
    {
        # single consonants are handled separately because almost all are
        # legal; ŋ is the usual exception.
        "pr",
        "br",
        "tr",
        "dr",
        "kr",
        "gr",
        "pl",
        "bl",
        "kl",
        "gl",
        "fl",
        "fr",
        "θr",
        "ʃr",
        "sp",
        "st",
        "sk",
        "sm",
        "sn",
        "sl",
        "sw",
        "tw",
        "dw",
        "kw",
        "gw",
        "θw",
        "pj",
        "bj",
        "tj",
        "dj",
        "kj",
        "gj",
        "fj",
        "vj",
        "mj",
        "nj",
        "lj",
        "hj",
        "sj",
        "zj",
        "θj",
        "ðj",
        "spr",
        "str",
        "skr",
        "spl",
        "skl",
        "skw",
        "spj",
        "stj",
        "skj",
        "sprj",
        "strj",
        "skrj",
        "tʃ",
        "dʒ",
    }
)

_ILLEGAL_SINGLE_ONSETS = frozenset({"ŋ"})


def normalize_ipa(raw: str) -> str:
    """Trim a pasted IPA string and fold its syllable separators.

    Outer slashes or square brackets are accepted because dictionaries often
    paste ``/ˈθaɪəˌzaɪd/``. Dots are a common syllable separator in IPA
    dictionaries, so they become spaces. Existing spaces are preserved.
    """

    text = raw.strip()
    if len(text) >= 2 and (
        (text[0] == "/" and text[-1] == "/")
        or (text[0] == "[" and text[-1] == "]")
    ):
        text = text[1:-1].strip()
    text = text.replace(".", " ")
    return " ".join(text.split())


def syllabify_ipa(raw: str) -> str:
    """Insert word boundaries before stressed syllables in an IPA string.

    The input must be normalized with :func:`normalize_ipa`. Strings that
    already contain a space are returned unchanged; a space means the caller
    has already chosen the boundaries.
    """

    if not raw or any(character.isspace() for character in raw):
        return raw

    tokens = _tokenize(raw)
    stress_indices = [
        index for index, token in enumerate(tokens) if token in _STRESS_MARKS
    ]
    if len(stress_indices) < 2:
        # A single stress at the start of a word does not need a boundary.
        # A single stress later in the word does, because the consonants before
        # it belong to the previous syllable.
        if not stress_indices:
            return raw
        if _has_nucleus_before(tokens, stress_indices[0]):
            _split_at_stress(tokens, stress_indices[0])
        return _join(tokens)

    # Right-to-left keeps the indices of earlier stress marks valid.
    for stress_index in reversed(stress_indices):
        _split_at_stress(tokens, stress_index)
    return _join(tokens)


def _split_at_stress(tokens: list[str], stress_index: int) -> None:
    nuclei = [
        index for index, token in enumerate(tokens) if _is_nucleus(token)
    ]
    previous = [index for index in nuclei if index < stress_index]
    following = [index for index in nuclei if index > stress_index]
    if not previous or not following:
        return

    previous_nucleus = previous[-1]
    next_nucleus = following[0]
    consonants = [
        index
        for index in range(previous_nucleus + 1, next_nucleus)
        if _is_consonant(tokens[index])
    ]

    onset_size = 0
    for size in range(len(consonants), 0, -1):
        candidate = [_base(tokens[index]) for index in consonants[-size:]]
        if _is_legal_onset(candidate):
            onset_size = size
            break

    if onset_size == 0:
        # Nothing can start the next syllable; the boundary is before the
        # stress mark, which leaves the consonants as the previous coda.
        tokens.insert(stress_index, " ")
        return

    onset_start = consonants[-onset_size]
    stress_mark = tokens[stress_index]

    if stress_index < onset_start:
        # The stress mark is before the onset consonants. Move it to the
        # position Piper expects: primary stress before the onset, secondary
        # stress after it. This is what turns ``ˌz`` into ``zˌ``.
        del tokens[stress_index]
        onset_start -= 1
        insert_at = (
            onset_start
            if stress_mark == _PRIMARY_STRESS
            else onset_start + onset_size
        )
        tokens.insert(insert_at, stress_mark)

    tokens.insert(onset_start, " ")


def _has_nucleus_before(tokens: list[str], stress_index: int) -> bool:
    return any(
        _is_nucleus(token) for token in tokens[:stress_index]
    )


def _tokenize(ipa: str) -> list[str]:
    tokens: list[str] = []
    for character in ipa:
        if character in _STRESS_MARKS:
            tokens.append(character)
        elif _is_modifier(character):
            if tokens:
                tokens[-1] += character
            else:
                tokens.append(character)
        else:
            tokens.append(character)
    return tokens


def _is_modifier(character: str) -> bool:
    return character in _MODIFIERS or bool(unicodedata.combining(character))


def _base(token: str) -> str:
    normalized = "".join(
        character
        for character in token
        if character not in _MODIFIERS
        and not unicodedata.combining(character)
    )
    return normalized.replace("ɹ", "r").replace("ɡ", "g")


def _is_nucleus(token: str) -> bool:
    base = _base(token)
    if not base:
        return False
    if token in _STRESS_MARKS:
        return False
    if _SYLLABIC in token:
        return True
    return base[0] in _VOWELS


def _is_consonant(token: str) -> bool:
    if token in _STRESS_MARKS or _is_nucleus(token):
        return False
    return bool(_base(token))


def _is_legal_onset(parts: list[str]) -> bool:
    cluster = "".join(parts)
    if not cluster:
        return True
    if len(cluster) == 1:
        return cluster not in _ILLEGAL_SINGLE_ONSETS
    return cluster in _LEGAL_ONSETS


def _join(tokens: list[str]) -> str:
    return " ".join("".join(tokens).split())

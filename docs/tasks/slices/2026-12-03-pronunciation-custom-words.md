---
title: "Pronunciation custom words"
summary: "A plain word/IPA file and a Settings form let the learner override the local voice for terms it mispronounces, with automatic spacing before stressed syllables."
status: "Delivered"
date: "2026-12-03"
adrs: "0236"
---

# Pronunciation custom words

## Objective

Fix the handful of terms the local Piper voice phonemizes incorrectly without building a
pronunciation library or pack system. The learner supplies a word and its IPA; the app
spaces the IPA before stressed syllables and uses it for that whole-word match in Review.

## Changes

- **Domain:** `modules/pronunciation/syllables.py` normalizes pasted IPA and inserts a
  boundary before stressed syllables with a maximum-onset consonant split. Secondary
  stress moves behind the onset, reproducing the accepted `ˈθaɪə zˌaɪd`; primary stress
  stays before it, reproducing `ˌhaɪpɒk ˈsiːmiə`.
- **Domain:** `modules/pronunciation/custom_words.py` validates a word and IPA, auto-spaces
  an unspaced IPA, parses `word<TAB>IPA` and `word = IPA` lines, and wraps whole-word
  matches in Piper's `[[...]]` block. The transformed text joins the cache key.
- **Storage:** `infrastructure/pronunciation/custom_words.py` reads and atomically writes
  `custom-words.txt` beside the voice folders, preserving comments and unrelated lines
  and reloading after an external edit. The file is shared by desktop profiles.
- **API:** `GET`, `PUT`, and `DELETE /v1/pronunciation/custom-words` manage the list;
  `POST /v1/pronunciation/custom-words/syllabify` returns a spacing preview. Validation
  uses the existing error envelope. No database or settings change.
- **Settings:** **Custom words** in Settings → Study → Pronunciation lists saved entries
  and saves, plays, suggests spacing for, and removes words through the client.
- **Docs:** help page `docs/help/pronunciation.md`, `docs/help/settings.md`,
  `docs/help/review.md`, `docs/architecture/workbench.md`, `docs/testing.md`, and ADR 0236.

## Verification

- `uv run pytest tests/unit/pronunciation tests/integration/pronunciation -q`
- `uv run ruff check .`
- `uv run mypy src`
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`,
  `pnpm client:test`
- `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build`
- `pnpm docs:generate`, `pnpm docs:check`
- `pnpm ci:backend`, `pnpm ci:frontend`

## Follow-ups

- Automatic inflection matching and homograph context are deliberately out of scope.
- A full syllable splitter for IPA with no stress marks is a possible later enhancement.
- Kokoro or another engine remains a separate decision; this slice does not change the
  Piper voice.

---
title: "0236 — Pronunciation custom words and stress-boundary spacing"
summary: "A plain word/IPA file beside the voice lets the learner override the phonemizer for a few terms, with automatic spacing before stressed syllables; no pack, dictionary, or database."
status: "Accepted"
date: "2026-12-03"
---

# 0236 — Pronunciation custom words and stress-boundary spacing

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** ADR 0234 (local pronunciation helper), ADR 0003 (portable storage),
  ADR 0118 (desktop-local profiles)

## Context

The local Piper voice is accurate for common English but its phonemizer mispronounces
some medical terms. `hypoxemia` becomes `hˌaɪpoʊzˈɛmiə` instead of `ˌhaɪpɒkˈsiːmiə`.
Replacing the acoustic model does not fix this: Kokoro-82M phonemizes the same text with
the same frontend and also gets the word wrong. The useful correction is a learner-supplied
IPA for the term.

The learner rejected a pronunciation library or pack system. The requirement is a small
personal vocabulary, not another collection with metadata, import/export, or per-language
packs. The known working form for `thiazide` is `ˈθaɪə zˌaɪd`: the space matters because
Piper treats it as a word boundary, and the stress marks alone do not change the default
pronunciation.

## Decision

1. Store custom pronunciations in one plain `custom-words.txt` beside the installed voice
   folders. Each line is `word<TAB>IPA`; `word = IPA` is also accepted, and `#` starts a
   comment. The file is shared by profiles on a desktop installation, like the voice.
   There is no database table, migration, pack, manifest, or per-language metadata.
2. Add pronunciation API routes for the file: `GET`, `PUT`, and
   `DELETE /v1/pronunciation/custom-words`, plus
   `POST /v1/pronunciation/custom-words/syllabify` for a spacing preview. These routes
   edit the model folder, never cards, notes, reviews, or preset settings.
3. Match whole words and phrases case-insensitively, longest phrase first, and wrap every
   match in Piper's `[[...]]` block before synthesis. The transformed text is the speech
   and the cache identity, so changing an entry cannot replay the old WAV and unrelated
   words keep their cache.
4. When an entry's IPA has no spaces, insert a boundary before each stressed syllable
   using a maximum-onset consonant split. A secondary stress mark moves behind the onset
   of the separated syllable; a primary stress mark stays before it. This turns
   `ˈθaɪəˌzaɪd` into `ˈθaɪə zˌaɪd` and `ˌhaɪpɒkˈsiːmiə` into `ˌhaɪpɒk ˈsiːmiə`.
   Existing spaces are preserved, so the learner can always override the suggestion.
5. Add **Custom words** to Settings → Study → Pronunciation: a list, Word and IPA fields,
   **Suggest spacing**, **Save word**, and **Play**/**Remove** actions. The form writes the
   same text file and does not add a new settings contract or a backend settings row.
6. Keep the feature English/Piper-scoped. Do not add automatic inflection, homograph
   context, a bundled dictionary, or a full syllabifier for words with no stress marks.

## Consequences

- A learner can fix a handful of terms without maintaining a dictionary. The cost is one
  exact spelling per entry; plurals and inflections need their own lines.
- The custom file is an installation asset beside the voice, so it is not included in the
  library backup and is not profile-local. Removing the models folder disables both the
  voice and the custom words.
- The automatic spacing is deliberately stress-boundary-only. It matches the accepted
  `thiazide` form and avoids splitting every syllable, which makes the voice choppy.
  If an entry has no stress marks, the learner must place boundaries manually.
- The corpus stays local. The API only reads and writes the text file; no network request,
  telemetry, or generated audio is added.

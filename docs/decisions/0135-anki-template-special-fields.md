---
title: "0135 — Anki template special fields, conditionals, and filters"
summary: "Templates only substituted note fields and the Multiple Choice virtual tokens. Anki templates also use special fields ({{FrontSide}}, {{Tags}}, {{Type}},…"
status: "Accepted"
date: "2026-11-12"
---

# 0135 — Anki template special fields, conditionals, and filters

- **Status:** Accepted
- **Date:** 2026-11-12
- **Supersedes:** ADR 0030's simplification of conditionals and typed answers, and
  ADR 0033's "no Anki template language" boundary.

## Context

Templates only substituted note fields and the Multiple Choice virtual tokens. Anki
templates also use special fields (`{{FrontSide}}`, `{{Tags}}`, `{{Type}}`, `{{Deck}}`,
`{{Subdeck}}`, `{{Card}}`, `{{CardFlag}}`), conditional sections, and filters. A
`{{FrontSide}}` token rendered empty and could not be saved, so imported or hand-written
Anki templates behaved differently from Anki.

## Decision

Templates are parsed by one documented grammar implemented in Python
(`modules/content/template_language.py`) and TypeScript
(`src/noteTypes/templateLanguage.ts`). Previews must parse unsaved drafts locally, so two
implementations are required; a shared fixture table executed by pytest and Vitest keeps
them aligned.

- **Special fields** are rendered per card and HTML-escaped: `Tags` (space-joined),
  `Type` (note-type name), `Deck` (full `::` path), `Subdeck` (last path component),
  `Card` (template name), `CardFlag` (`flag0`–`flag7`), and `CardID` (the card's UUID).
  `FrontSide` renders the fully evaluated front, including markers and filter output; it
  is back-only and renders empty on the front. No automatic injection into existing
  templates.
- **Conditionals** (`{{#Field}}`, `{{^Field}}`, nested) render per side. On the front they
  gate card generation in addition to the existing `requires_field` shortcut. fsrs-cards
  does not adopt Anki's broader "a front with only static text creates no card" rule,
  because it would remove existing cards.
- **Filters**: `text:` (strip HTML), `hint:` (collapsed reveal), `type:` with `nc`/`ci`
  (inline typed box; case-sensitive by default, unlike the legacy whole-answer toggle),
  and `furigana:`/`kana:`/`kanji:`. At most one typed box per card type.
- **Segments** gain `hint` and `type` kinds; `type` carries the expected text and its
  modifiers. Basic cards now carry segments like Multiple Choice, so the review panel can
  render hints and typed boxes inline.
- **Excluded:** TTS (`tts`, `tts-voices:`, `[anki:tts]`) is deferred to a future slice.
  `{{cloze:…}}` is not supported because fsrs-cards models Cloze as a note-type kind that
  generates one card per deletion; Anki needs the filter only because its cloze note type
  is itself a template. `{{c1}}` conditionals and `<hr id=answer>` are also out of scope.

Template saves validate strictly: known field/special/filter names, legal modifiers,
balanced conditionals, `choices`/`correct_answers` only on field-based Multiple Choice,
and `correct_answers` never on the front. Rendering and Library JSON imports stay lenient:
unknown tokens render empty until the template is edited.

## Consequences

- Imported Anki templates render their special fields and conditionals; previews and
  review use the same rules.
- Card-content caching must invalidate when tags, deck paths, or flags change, because
  they now participate in rendering.
- Two parsers must stay in step; the shared fixtures are the gate.
- `{{cloze:…}}` templates from Anki still need conversion to the Cloze note type. TTS
  templates render their text without audio until the deferred slice.

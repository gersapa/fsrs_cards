---
title: "0031 — Terminology: note, note type, template, card type, card"
summary: "The words \"card\", \"card type\", \"template\", and \"note type\" drifted across the brief, architecture documents, ADRs, code, and UI. \"Card type\" sometimes meant a…"
status: "Accepted"
date: "2026-11-01"
---

# 0031 — Terminology: note, note type, template, card type, card

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

The words "card", "card type", "template", and "note type" drifted across the brief,
architecture documents, ADRs, code, and UI. "Card type" sometimes meant a template and
sometimes the shape a template presents; cards were sometimes described as containing
their content, although content is rendered from the note each time. This ambiguity made
the note-type work harder to explain and to test.

Anki calls a template a "card type". This product needs a sharper model because a
template can create a differently named card type and because cloze templates create many
cards from one template.

## Decision

Adopt these definitions everywhere — brief, architecture, ADRs, help pages, and UI:

- **Note** — the authored content: one value per field defined by its note type, plus
  its deck and tags. Notes are divided by note types.
- **Note type** — the content schema: field definitions and one or more templates, plus
  per-type options. A note type presents a note's content through its templates.
- **Template** — a presentation recipe inside a note type: which fields appear on the
  question and answer, in what order and style, and the condition under which a card is
  generated. Each template creates one **card type**.
- **Card type** — the presentation shape that a template creates (Forward, Reverse,
  Cloze, Multiple Choice…). A card type is a definition, not a reviewable instance.
- **Card** — one repetition unit produced from a note and a card type. It owns its
  repetition data (FSRS memory state, review history, priority, retention override,
  flags, burial, suspension) and renders its content from the note's current field
  values through the template.

Rules that follow:

- A note owns field **values**; its note type owns field **definitions**.
- Content is rendered on demand, never copied into the card. Editing a note changes what
  every one of its cards displays and never touches repetition data.
- Several cards from one note share content sources but have independent repetition
  data.
- A template decides whether a card exists (always, only while a required field has
  text, or once per cloze ordinal). The note-type name never decides generation.
- "Card type" is never used as a synonym for "template"; when both are meant, write
  "template (which creates card type X)".

## Naming in the code and schema

Schema and code identifiers are unchanged to avoid a risky migration: `card_templates`
stores templates, `card_definitions` is the card's content binding, and `cards` owns
the repetition data. Documentation translates the identifiers into the vocabulary above;
the pair (`card_definitions` row + `cards` row) is one card.

UI labels stay aligned with the vocabulary: the editor's **Cards…** window opens
**Card types for {note type}** and lists the card types each template creates.

## Consequences

- `docs/architecture/domain-model.md` opens with the canonical glossary; the brief,
  database and workbench architecture documents, help pages, CLAUDE.md, and the roadmap
  use the same wording.
- ADR 0004 remains the note/card separation decision; this ADR only fixes the words.
- No schema change, no migration, and no behavioral change.

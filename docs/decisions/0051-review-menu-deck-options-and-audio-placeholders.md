---
title: "0051 — Deck options entry and audio placeholders in the review menu"
summary: "ADR 0028 deliberately left deck options and audio actions out of the reviewer's card-actions menu: deck options were considered a separate concept already…"
status: "Accepted"
date: "2026-11-03"
---

# 0051 — Deck options entry and audio placeholders in the review menu

- **Status:** Accepted
- **Date:** 2026-11-03

## Context

ADR 0028 deliberately left deck options and audio actions out of the reviewer's card-actions
menu: deck options were considered a separate concept already reachable from the Decks
sidebar, and the product has no audio pipeline. In practice, changing a deck's scheduling
options while reviewing required leaving the card, and the absent audio actions made it hard
to see which Anki affordances are still missing.

## Decision

- The Review panel's card-actions menu gains a **Deck** section below the Note section. Its
  single entry, **Deck options**, emits `deck.optionsRequested` with the current note's
  `deck_id`; the shell focuses the existing Deck Options panel for that deck or opens a new
  one. The entry is disabled while the note is still loading.
- The menu gains an **Audio** section below Deck. It lists **Replay audio**, **Pause audio**,
  **Audio -5s**, **Audio +5s**, **Record own voice**, and **Replay own voice** as disabled
  placeholders with a `soon` hint. No playback or recording behaviour is added by this ADR;
  the entries exist so the gap stays visible during development.
- The menu remains an absolutely positioned popover that opens upward from the card's bottom
  bar; its existing scroll area absorbs the additional entries.

This supersedes the "Discarded from Anki's menu" bullet in ADR 0028 for `Options` and the
audio actions. The rest of ADR 0028 remains in force.

## Consequences

- No schema, API, or scheduling changes. Deck options reuse the existing
  `deck.optionsRequested` event and the existing Deck Options panel.
- Audio actions remain inert until a playback/recording pipeline is designed; removing the
  `disabled` attribute is the visible marker that the feature has landed.
- The card-actions end-to-end test asserts the new group titles and representative
  placeholder states.

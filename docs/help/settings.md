---
title: "Settings"
summary: "Settings is the program's configuration index: theme, study calendar, presets, review shortcuts, pronunciation, search, automation, backups, and the desktop profile."
status: "Active"
date: "2026-11-20"
---

# Settings

**Settings** holds the program's configuration. The left column indexes the
categories; the page shows one category at a time and keeps your scroll position.
The **?** in the header opens this page. Each category also has a **?** that
opens the closest topic, and sections with their own **?** link to their full
guide.

## Appearance

- **Theme** — the color theme. Forty-two options are grouped as Essentials,
  Colorful dark, Colorful light, Popular dark, More dark, Popular light, and
  More light. Tone tabs (All, Dark, Light) and a search box narrow the
  gallery; palettes include popular editor and Obsidian themes plus vivid
  colored dark and light palettes. Each is previewed with its real colors.
- **Card text size** — the starting size for card text on the front and back,
  from 25% to 400% (100% is normal). A note type's own CSS still overrides it.
  The same scale changes with **Ctrl/Cmd + +**, **Ctrl/Cmd + -**, and
  **Ctrl/Cmd + wheel**; **Ctrl/Cmd + 0** resets it. The choice is stored in the
  active profile.
- **Media Library thumbnails** — the thumbnail size used by the Media Library
  browser.
- **Grading buttons** — **Tinted fill**, **Soft wash** (default), or **Tinted
  outline**. The choice is saved in the active profile and is independent of the
  color theme; the fixed rating hues mix with the active theme surfaces. Rating
  labels and intervals are centered, and the single **Next card** / **Show
  answer** action follows the same style using the theme accent without changing
  its size.
- **Review theater** — the scrim transparency (default 30%) and maximum width
  (default 60% of the screen) of Review's floating Theater window and the
  Overview summary shown inside it. The choice is stored in the active profile.

## Study

- **Next card** — pause after each rating: the graded card stays on screen with
  its answer and statistics until **Next card** (or Space/Enter) shows the
  following card.
- **Pronunciation** — whether Review speaks words and selections, the desired language,
  the installed voice, playback speed, and an optional pause in milliseconds before
  playback. **Custom words** adds a word or phrase and the IPA to speak for it, with a
  spacing suggestion for stressed syllables. Everything runs on this device; the voice is
  a separate download. See [Pronunciation](pronunciation.md) for installation, custom
  words, storage, and troubleshooting.
- **Review shortcuts** — the single keys that rate a card during review.

## Keyboard shortcuts

- **Active keys** — Show answer (Space/Enter), the rating keys from Study, Next
  card after a rating (Space/Enter), **Alt+B** to bury the card, **E** to edit
  the note, and Escape to cancel the repetition.
- **Placeholders** — the card, note, deck/media, and assistant actions that have
  no binding yet, grouped by title and shown as **Not assigned**. See
  [Keyboard shortcuts](keyboard-shortcuts.md).
- **Capture shortcuts** — the two Fast Add/editor shortcuts and their toggles.
  See [Capture shortcuts](capture-shortcuts.md).
- **Study calendar** — time zone chosen from a list of common IANA zones,
  day-start hour, default preset, and the card retention choices shown in
  review. A new profile starts with the device's time zone (UTC is the
  fallback). The time zone and day-start hour define the study day and are
  saved in the active profile.
- **Presets** — FSRS parameters, desired retention, new/review daily limits,
  maximum interval, and fuzzing.
- **Review shortcuts** — the four rating keys. See [Review](review.md).
- **Importance labels** — the three tiers and their values. Each row has a label and a
  value from 1.0 to 9.9; the defaults are **a — Vital 9.0**, **b — High-Yield 5.0**, and
  **c — Testable 2.0**. Values must stay ordered a > b > c, and a save that breaks the
  order is refused. The labels are global for the collection.

## Scheduling tools

The allowed scopes and FSRS Helper-style actions, reschedule options, and manual
due-change controls. These actions appear in the Browser and Review card menus;
see [Browse](browse.md) and [Review](review.md).

## Review & search

- **Statistics** — which graphs appear in each Graphics Statistics tab. See
  [Graphics Statistics](graphics-statistics.md) and [Statistics](statistics.md).
- **Browser editor** — whether the Browser opens its embedded editor by default.
- **Drag and drop** — whether deck, tag, and flag drops ask before applying.
- **Browser search** — live search, match case, the semantic index, and the row preview
  delay (200–2000 ms; the answer-side thumbnail appears after this hover dwell).
- **Quick search tool** — row count, preview delay, and preview width for Quick
  Search. See [Browse](browse.md).

## Assistant & automation

- **Fast Add suggestions** — tag/deck caps and minimum similarity. See
  [Fast Add](fast-add.md).
- **Note editor tag suggestions** — the editor's suggested tag chips. See
  [The note editor](note-editor.md).
- **Media Library tag suggestions** — sources, display caps, and semantic
  matching for media tags. See [Media](media.md).
- **External assistant** — create and revoke scoped tokens for the assistant
  bridge. See [Assistant](assistant.md).

## Data & backups

- **Library backups** — the backup folder, retention, history, and restore. See
  [Backups](backups.md).
- **Transfer** — import/export defaults. See [Import and export](transfer.md).

## Profile

The desktop-local profile name, optional password, and delete/erase actions. See
[Profiles](profiles.md).

## Saving

Sections that write backend settings have their own **Save** button. Profile-local
toggles, such as the capture shortcuts and the Browser editor default, save as
soon as they change. Changing a setting never rewrites card content or review
history; scheduling-related settings affect future scheduling only.

Related help: [Profiles](profiles.md), [Review](review.md), [Browse](browse.md),
[Backups](backups.md), [Import and export](transfer.md).

---
title: "0239 — Review presentation mode survives child panes"
summary: "Focus/Theater is remembered per Review pane for the session and suspended while the pane is inactive, so opening the Notes editor, Browse, or another child and returning restores the mode."
status: "Accepted"
date: "2026-12-07"
---

# 0239 — Review presentation mode survives child panes

- **Status:** Accepted
- **Date:** 2026-12-07
- **Related:** ADR 0200 (Focus and Theater modes), ADR 0199 (Escape on the question
  side), ADR 0038 (detached panes and no tabs)

## Context

ADR 0200 made Focus and Theater session-only component state and reset them when
another pane became active. Review shares its Dockview group with the panes it opens:
the Notes editor round trip (`note.editRequested` → `showPanelInstance`) removes the
Review panel, so `ReviewPanel` unmounts and its local mode is lost. The same happens when
Browse or another child pane replaces Review. Closing the child therefore returns to a
Normal Review, even though the user chose Focus or Theater for that review session.

## Decision

- **The mode is remembered per Review pane for the session.** A module-level map keyed
  by the stable `PanelInstance.id` (`reviewPresentationSession.ts`) holds the mode.
  `ReviewPanel` restores it in a layout effect on mount and mirrors every change back. It
  is still not written to the Dockview layout, a panel config, profile storage, the
  backend, or the session, and a reload returns to Normal.
- **Only the active pane applies the mode.** While the Review pane is inactive it renders
  as its normal docked surface; the remembered mode reapplies when the same pane is
  active again. This replaces ADR 0200's reset-on-inactive rule: an inactive Review can no
  longer leave a fixed surface or scrim over another pane, and switching back restores
  the mode. Focus trapping follows the applied mode, not the remembered one.
- **Every child returns the mode, not only the editor.** The memory is keyed by the
  Review instance, so a child that replaces Review and a return through pane history
  (`showPanelInstance` reuses the id) restore it. The Notes editor's existing resume
  request is unchanged; the child itself always opens in the normal dock.
- **A restored Theater window recenters.** It still opens at the configured proportions;
  the manual size and position of the previous window are not restored (ADR 0200).
- **No backend, schema, API, scheduler, or layout-version change.**

## Consequences

- Opening **Card actions → Edit note**, **Browse**, or another child from Focus/Theater
  and returning restores the same mode; the child opens normally.
- An inactive Review keeps its choice and reapplies it on activation instead of
  resetting.
- The mode is still local to the pane and the session; it is not restored on reload or
  shared with another window.
- `tests/reviewPresentationSession.test.ts` covers the memory;
  `e2e/review-presentation.spec.ts` covers the Focus/Theater editor round trip and the
  Browse return.

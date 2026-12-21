---
title: "Workbench Sessions"
summary: "Session start, study flow, review UI, return to the Overview, and pronunciation behavior."
status: "Active"
date: "2026-12-07"
---

# Workbench Sessions

- **Status:** Session UI and pronunciation behavior in the workbench.
- **Date:** 2026-12-07

## Session UI

- **Start session (composable set, Slice 15, ADR 0045):** choose a scope
  (deck/subtree, tag, saved group), a **filtered** universe (every matching card, due or
  not; new cards only when explicitly included), an optional **target**, optional
  **weighted** allocation (a saved profile or per-deck weights), an optional **ahead** axis,
  category order, importance-first/due-first, and randomization. The panel shows a running
  set and its remaining/reviewed/dropped counts. Starting a set pauses the running one,
  never abandons it.
- **Session history:** the newest 20 sessions with status, scope, and
  planned/reviewed/skipped counts. The **Scope** column names the set's deck path,
  tag, query, saved group, card selection, or “All due cards”, so a paused set is
  identifiable before it is resumed. Rows support single, Ctrl/Cmd-toggle, and
  Shift-range selection, Arrow/Home/End/
  Page navigation, Ctrl/Cmd+A, Escape, Space, Enter/double-click resume, and Shift+F10 or
  the context-menu key. While the panel is the active pane, Ctrl/Cmd+A selects every
  loaded row from anywhere in the panel — the grid, the header, the toolbar, or the
  background (including a sidebar button that still has focus after opening it) — without
  moving focus; text fields, open menus, and modal dialogs keep their native select-all.
  A toolbar and a per-row `⋯`/right-click menu offer **Resume** (one paused set; the
  running set pauses), **Pause** (the running set), and **End** (the selected
  running/paused sets, after an in-panel confirmation). End is terminal for the set but
  keeps the row and its counts; unreviewed cards remain in the collection. The table stays
  visible during refreshes and reports action results in a live region.
- **Session recycle bin:** the History / Recycle bin toggle switches the same table and
  selection model, including the panel-wide Ctrl/Cmd+A. History adds **Delete** (soft
  delete): it confirms, moves the selected rows out of history, and keeps their logs,
  statistics, and allowance tags; an active set is paused first. The bin lists only deleted sessions newest-deletion first and offers
  **Restore** (clears the flag; status is unchanged, so a paused set is resumable) and
  **Delete permanently** (confirmed; removes the session and its item rows but never the
  review logs). Purge warns that ahead/filtered reviews will count as normal afterward.
  There is no automatic purge.
- **Filtered + weighted:** weights resolve over the first-level deck branches present in
  the filtered universe (the selected decks when the scope is deck-only; otherwise each
  card's top-level ancestor). A branch with no eligible member receives no slots and the
  coverage reports the unallocated remainder.
- **Weighted review:** target count, per-deck weight rows (0–100, one decimal), saved
  profile selection or save, ordering/randomization settings, and the returned allocation
  (effective target, per-deck allocation/eligibility/shortfall, learning outside). The
  existing Review panel handles the queue.
- **Review:** after the queue empties on an ahead-enabled session, show a warning and a
  horizon/target form that appends ahead cards. Ahead/filtered review results show up in
  statistics and session history by kind.
- **Review:** multiple-choice cards are served through the presentation endpoint. Choices
  are the note type's `choice_1`…`choice_12` fields, discovered by name and sorted
  numerically (ADR 0128); the correct field uses the letter for the choice number. Correct
  options are assigned random display positions first, the distractors fill the rest, and the
  list is labeled `a)`, `b)`, `c)`, … in display order up to `l)`. Selecting a choice only
  marks it
  (a card with one correct answer uses a radio group, two or more use checkboxes, regardless
  of the type's authoring permission); **Show answer**
  submits the selected IDs and reveals the template back, with correct rows green,
  selected-wrong rows red, the template's `Correct answer(s): c), d)` line, and the
  Correct/Incorrect verdict. Correctness is an exact set match (ADRs 0046, 0050). Choice
  rows keep the radio/checkbox, letter, and text on one line on the card background,
  inherit the card's font size/family, and can be restyled through the template CSS
  (`ul`/`label`), which is applied after the app default stylesheet (ADR 0247); long text
  wraps under itself, and a paragraph gap separates the stem from
  the list. The Preview window reveals the back without requiring a selection and applies
  the same scoped template CSS as the live preview and the Review card. Every card face
  uses the global `.card` base (`text-align: left`) and `TemplateSegments`' left-aligned
  80ch column; the face wrappers do not set `text-align`, so a note type's scoped CSS
  still overrides the alignment. Review centers that column in the card body (the card
  width minus any vertical scrollbar) along with the card's top meta row and history
  footer, so text stays left-aligned inside a centered reading column. The template editor's Back label is preview chrome
  outside the card flow, so its Front and Back first lines share the card origin
  (ADR 0203). It is a non-modal
  `FloatingWindow` portaled to the owning window body: the card is shown at real review
  size (no transform/scale), text wraps to the window, and the card face scrolls inside a
  fixed card tab row and a fixed review/Close footer. It opens at 80% of the owning
  viewport, can be dragged by its title bar and resized from the corner, and is hard-capped
  at 80% by `floatingWindowGeometry`'s fractional maximum. Its position and size are
  profile-scoped (`fsrs-cards.note-editor.preview-window.geometry.v1` through
  `profileStorage()`, implemented in `noteEditor/previewWindowPreferences.ts`) and restored
  clamped to the current viewport, so a large-screen or popout placement cannot strand it
  off-screen. The window uses the floating-window Escape stack: one Escape closes the
  topmost floating window and the next reaches the host, with focus returning to the
  Preview trigger. A front
  template without `{{choices}}` is a self-graded free-recall card: no presentation, Show
  answer reveals the template's label followed by the generated `a) text` key rows in
  authored order, and rating records no correctness.
  Typed-answer cards show a **Type the answer** input and compare after trimming,
  case-folding, and collapsing whitespace. Both reveal correctness before the manual rating.
  Other note types keep the reveal-then-rate flow (ADRs 0046, 0049, 0050).
  Image Occlusion cards render the image with SVG masks: `hide_all_guess_one` hides every
  mask and reveals the target on the answer, `hide_one_guess_one` hides only the target, and
  `hide_all_reveal_all` reveals every mask. An answer-side **Toggle masks** control reveals
  all masks temporarily (ADR 0108).
- **Review stream (Slice 13, ADR 0045):** with no active session the Review panel renders
  `GET /v1/review/queue` instead of requiring a Start action. The queue is recomputed on
  every load and after each rating, so stopping needs no End. The header shows the stream
  counts (`<due> due · <n> learning · <n> review · <n> new`, where due is learning +
  review, so new cards are never counted as due) and a scope chip (`All decks` or the
  deck chosen by Study Now, with **Show all**); each count is neutral text preceded by a
  small state-colored dot (due red, learning yellow, review green, new blue) and the
  card's top-right shows the current state (New blue, Learning yellow, Review green,
  Relearning orange) with
  `Importance: <label>` from the user's importance labels. Session headers keep the neutral
  `remaining · reviewed · dropped` text.
  Review shows only the current set or the stream; paused sets are not listed here and
  are resumed from Session History. An empty queue reads “Nothing is due today”
  (or “Nothing is due in <deck>”). Stream submissions send `session_id: null` and a stable
  client-generated `review_log_id` so retries are idempotent; card actions that remove the
  card refetch the queue. The Start Session launcher remains the explicit set entry point.
- **Ad-hoc modes (ADR 0204):** the Browser selection and row menu, Quick Search Review
  (Enter Standard, Shift+Enter Forced), and query/tag Study Now emit
  `review.adHocRequested` instead of starting a set. The request is held in
  `shell/adHocReview.ts` until Review mounts, so selecting in Browse still opens the
  queue. Review loads the read-only `POST /v1/review/queue` as Standard, Forced, or Cram;
  Standard/Forced refetch after each grade, while Cram keeps a local remaining list and
  offers **Cram again** when it empties. Cram grades through `POST /v1/reviews/cram`: the
  first grade of the card's study day schedules normally, later grades show
  “Practice only — schedule unchanged” and expose no undo. The ad-hoc chip replaces the
  scope chip; **Exit** returns to the active session, which is never paused by an ad-hoc
  action.
- **Review opens on the card; Escape returns to the Overview (ADR 0241):** Review has no
  pre-flight summary. It opens directly on the first card for every origin: the stream, a
  deck/query scope, filtered/weighted sets, a resumed set, and a newly started set. On
  the answer side Escape cancels the repetition back to the question side (ADR 0194). On
  the ungraded question side it abandons the attempt (no review log, scheduling change,
  or allowance claim; the typed answer, choices, reminder, and clock reset) and returns
  to the Overview for the origin scope. After a rating, Escape applies the held queue the
  pause was keeping (exactly as **Next card** does) and returns to the Overview; the
  grade is never cancelled or removed. In Focus or Theater the Overview summary takes over
  the same surface and mode; **Study Now** and **Open review** resume Review without
  leaving it, and Escape on the summary itself exits the mode to the normal Overview.
  Menus, dialogs, and the floating windows consume Escape first. The Overview is re-scoped to the deck or
  query and remembers the scope it replaced for one-step **Back**; a scope it cannot
  express (card selection, saved group, several decks, revision target) only focuses the
  panel, and the current-session block carries the details. After the last card Review
  shows a completion screen with the finished counts and **Back to Overview**; a finished
  set's screen stands until the next study starts. Opening or focusing Review moves focus
  onto the card surface unless a modal, a text field, or a control already inside Review
  owns it, so Alt+B, E, Space, and the rating keys work without an extra click.
- **Set progress and reconciliation (Slice 15):** a session header reports **remaining**
  first (plus reviewed and dropped counts), never an in-session reviewed count as
  completion. On open and resume the server reconciles planned items against current card
  state: missing/soft-deleted, suspended, or buried members drop; an ahead or filtered
  member drops when its card was reviewed after the set's snapshot; a due-driven member
  drops when it is no longer due. A same-day learning repetition that is due again stays
  pending. A set with nothing pending completes, and resuming such a set returns it
  completed so the panel falls back to the stream.
- **Review layout:** the panel fills its dock area; the card stretches to the remaining
  width and height, and its answer controls are pinned to the card's bottom edge: **Show
  answer** (sized to its label, centered) closes the front and the four rating buttons
  close the back. The card applies the app default stylesheet (ADR 0247) before its
  template's CSS (`content.css`, ADR 0040), all inside a scope class so it cannot alter
  the workbench; later template rules win equal-specificity ties.
  Space or Enter also reveals the answer from anywhere on the question
  side except text inputs, dialogs, and menus. On the answer side each rating's configured
  key (defaults 1/2/3/4, edited in Settings and stored per profile) submits it, and Space
  or Enter submit Good; inputs, focused buttons, dialogs, and menus keep their keys.
  Alt+B buries the current card on the question side, the answer side, and the graded
  pause; it is matched by physical key in the capture phase so a card media player cannot
  swallow it, and revealing an answer restores focus to the review surface after the Show
  answer button unmounts.
  Home scrolls the card on screen to the top and End to the bottom, PageUp/PageDown
  scroll it by a page, and ArrowUp/ArrowDown scroll it a few lines at a time, on the live
  card and on a past card in the history trail; a rating key set to an arrow keeps its
  rating on the live answer side, and typing and media surfaces, dialogs, and menus keep
  the keys.
  Preview and card
  history live in a right side pane toggled by the
  `Stats` button next to Skip (`aria-pressed`, active styling); the pane defaults closed
  and the choice is remembered per browser profile. Closing it gives the card the full
  width. Below 800px the side pane stacks under the card.
- **Optional Next card pause (ADR 0189):** Settings → Study → **Next card** keeps the
  card you just graded on screen after a rating — its question, answer, and statistics —
  until **Next card** (or Space/Enter) shows the following card. The queue update the
  server already wrote is held until then, so there is no blank transition screen and no
  hidden front at any point. The choice is profile-local under
  `fsrs-cards.review.next-card.v1`, defaults off, applies to the stream and to sessions,
  and is set only in Settings; the Review header carries no pause control. The Review panel
  subscribes to the preference, so a change applies without reload: turning it on affects
  the next rating only and never hides the card already on screen. While paused, the
  answer side and the card actions menu stay available, the flag button stays, the rating
  keys and answer auto advance are suppressed, and **Undo grade** remains in the card menu.
  The Stats/Preview pane describes the graded card — refreshed retrievability and history
  including the new review, with a "Statistics for the card you just graded." note — and
  switches to the next card's statistics only when **Next card** is pressed. The per-card
  timer freezes at the rating's duration and the next card's clock starts at **Next card**,
  so the pause never enters `duration_ms`; recognition presentations are served when the
  card is shown. Closing the floating Deck Options window during a pause moves on to
  the next card rather than re-opening a card that was already rated. A card action that
  removes the card, or a note action on its note, ends the pause and advances. The last
  card of a set pauses too; its **Next card** falls back to the completion screen.
- **Review history peek (ADR 0230, ADR 0231, ADR 0252, ADR 0269, ADR 0278):** the card
  footer's `‹`/`›` buttons and Ctrl/Cmd+ArrowLeft and Ctrl/Cmd+ArrowRight step through
  cards graded in this app run; plain arrows stay with the card. A
  past card replaces the surface read-only: it opens on its back and its top row carries
  the arrows, a **PAST CARD** chip, and its own **Front / Back** toggle (Space or Enter
  flips it while no button or field owns the key; the control's hover hint states this).
  The active side is a solid accent segment, so the comparison surface cannot be mistaken
  for an ordinary unselected control. There is no separate peek banner and no visible
  position, rating, or mode chip; a visually hidden `role="status"` region and the card's
  accessible label still announce the past-card position, rating, and side. The review
  header's queue-count chip and expanded controls are hidden while a past card shows. The trail is
  two arrow buttons on both the live and past card (ADR 0268): on a card wide enough for
  the kicker and the count chip they sit centered over the sheet on the kicker row, and on
  a narrower card they stay in the card footer at the bottom left. On a past card the
  `PAST CARD` marker and **Front / Back** control sit in the top row to the right of the
  kicker and wrap on narrow cards. The timer stays docked at
  the action bar's bottom right. The trail is hidden until the first card is graded. The
  note-type name in both card headers is capped at 32 code points (ellipsis included) and
  also ellipsizes when the row is narrow; the full name remains in the tooltip and
  accessible label.
  Ratings, Show answer, card tools, the Stats pane and its header button, and session
  controls are absent or disabled, and the assistant's current-card subject is cleared, so
  no surface describes the past card as live. The trail is one app-session in-memory list
  shared by every Review pane and Quick Find: it captures a snapshot when a graded card is
  left — **Next card**, Escape from the pause, or an immediate advance — keeps the newest
  100 entries, and does not reset on scope or deck changes, ad-hoc review, session
  start/pause/end, Cram again, pane removal, or layout reset. It clears on reload and on a
  profile switch (which reloads the workbench); **Undo grade** removes the restored card.
  A saved note edit refreshes the rendered card content of every trail entry for that note,
  so a past card shows the saved fields rather than the graded snapshot. A past card also
  carries the same inline selection formatting as the live card (ADR 0265): a format saves
  the stored note field and refreshes the trail entry in place, keeping the comparison,
  side, and held clock. A past card's selection menu also offers superscript/subscript
  and symbol replacement (ADR 0271), which save through the same path; a plain click
  on its rendered text places a bare caret, right-clicking that caret opens the
  symbols-only palette, and typing, Backspace/Delete (word chords included),
  Escape, and Ctrl/Cmd+Z undo with Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo edit or
  dismiss it through the same optimistic controller (ADRs 0272–0274). Editing a past
  card's note and closing the Notes editor returns to that past card in the trail with the
  side and held clock it had, and the live card underneath is restored as usual.
  The mode register is trail-only: a session grade is `null`, the stream is `standard`,
  ad-hoc Standard/Forced is that mode, ad-hoc Cram is `cram`, and a guest batch records
  its resolved mode. Ctrl/Cmd+ArrowRight returns from the newest past card to the live
  card; the oldest entry clamps. Escape leaves a past card
  before answer → question → Overview and before leaving Focus or Theater. Peek time is
  excluded from `duration_ms` (the live clock freezes and shifts back), and question and
  answer auto-advance timers are suspended until return. Arrows are ignored in typing and
  media surfaces, dialogs, menus, IME composition, and when an arrow is configured as a
  rating key on the live answer side. Nothing is written: review logs remain append-only and
  no scheduling state changes.
- **Quick Find (ADR 0248, ADR 0252):** Ctrl/Cmd+F opens a shell-owned modal window over the
  active pane. It searches with the Quick Search path and previews a card through the
  read-only card-content endpoint, so suspended and buried cards remain readable; only a
  deleted card is missing. It is now a search-and-select surface, not a grader: the reviewer
  selects one or many cards (checkbox/Ctrl/Shift-click, Space, Select all card results, Clear
  selection) or uses the row context menu, then reviews the selection in the target Review
  pane. The row menu's Preview opens a non-modal bare floating Preview replica of Review's
  slim surface: kicker, one white framed sheet, and a centered Show answer / four-rating
  slot in the profile's grading-button style. It omits queue counts, state/importance,
  the timer, and card-tool icons; ratings reset only the preview, and `×` or Escape closes
  it. Edit card, or double-clicking a card result, closes Quick Find and opens that
  result's note in the notes editor. Delete card confirms first, soft-deletes the card
  (the note too when it was the last card), drops it from the selection, and re-runs the
  search. Closing that editor reopens Quick Find on the
  restored pane with its query, selection, active row, and preview face; the shell holds
  the return trip and replays `review.overlayOpened`.
  A single card resolves Standard → Forced → Cram automatically; a batch requires the
  reviewer to pick a mode. Before closing, a preflight loads the chosen mode's queue and
  shows eligible versus skipped counts with reasons (not due, over limit, reviewed today,
  suspended, buried, live card, missing), offers the next mode (Standard → Forced, Forced →
  Cram), **Review eligible only**, **Unsuspend/Unbury & include**, and Cancel; there is no
  silent fallback. The selected card IDs and mode are handed to the Review pane through
  `review.guestBatchRequested`, and the batch emits `review.guestBatchEnded` when it closes;
  the former `review.quickFindGraded` event is gone. If no Review pane is open, the request
  is held and Review is focused. The pane runs a guest layer over the held live queue:
  sessionless grades, the live state/queue/stream and clock frozen, server queue order, a
  100-card cap, and an exact return to the held card, clock, queue, and scroll. Opening the
  Notes editor from a guest card round-trips the batch itself: the cursor, the guest card's
  side, input, and clock, and the held live surface return when the editor closes, so the
  edit never falls through to the live queue. Blocked
  cards are skipped and summarized; a mid-batch daily-limit refusal pauses with Continue
  remaining as Forced or Stop. Opening freezes the live card's clock, suspends
  question/answer auto-advance, and routes rating/reveal/history/card-tool keys away from
  Review; closing without a batch restores the clock with the overlay interval removed and
  restarts the full auto-advance interval, while a guest batch keeps the clock frozen until
  it ends and then restores it, leaving the card, peek index, queue, and scroll untouched.
  The overlay opens in its pane's owning document, so a detached Review keeps its own focus
  and window.
- **Quick Add freeze (ADR 0256):** Ctrl/Cmd+Alt+N opens the Fast Add window from any
  surface. Review panes share the overlay hold: the first `review.overlayOpened` freezes the
  card clock, the last `review.overlayClosed` restores it with the overlay interval removed,
  and every auto-advance, auto-reveal, rating, and navigation guard treats the hold like
  Quick Find. Saving in Fast Add buffers `note.saved`, `cards.changed`, and `media.changed`
  until close; the released `cards.changed` is marked `source: "capture"` and Review ignores
  it, so the visible card keeps its side, typed answer, selection, and scroll and the queue
  refreshes on the next grade. Browse and other panels refresh once after the window closes.
- **Review history window:** Alt+H, or **Review history** in the card actions menu, opens
  one shell-level read-only window for the focused card in Review (including a peeked past
  card), Browse, Quick Search, and the note editor. The request travels on the
  `reviewHistory.openRequested` event with a `source`, so panels never import each other.
  The window reuses `FloatingWindow` non-modally: it is draggable by its title bar and
  resizable, and the document-level Escape stack closes it before Review's card hierarchy.
  A Review opener anchors its bottom edge 20px above the visible
  `[data-testid="review-panel"]` and centres on that pane; the other sources anchor to the
  app window's bottom edge. Position is not remembered, so every open re-anchors. A Review
  opener also carries its `panelId` and follows that pane's `review.cardShown` event
  (grade + Next, or a peeked past card), reloading its rows for the new card; a
  `review.submitted`/`review.undone` for the card it shows refreshes the rows in place.
  The window fetches `GET /v1/cards/{card_id}/history` and `.../history/next` itself. The top
  **Next** row describes the waiting repetition (the upcoming counter and current
  lapses, due date with **Future** as its time unless the card is in a learning
  step, the interval the last review scheduled (`scheduled_interval_seconds`),
  type, memory state, and expected retrievability at due); its Grade reads
  **Future**. Its **DR** is the card's current desired retention, while a reviewed
  row's **DR** is the value stored with that review. The rest show
  No, Rep, Date Time, Type, DR, Grade, Post, Int, Dif, S, Ret, and Time. **Date Time**
  renders the date in fixed-width `yyyy.mm.dd` and the time in a lighter tone, separated
  by a gap rather than a punctuation mark; a **Future** placeholder keeps the accent. The
  **Date Time** header mirrors the two-part cell. Fixed column widths total 59rem, so
  switching cards never shifts the columns, and a narrow window scrolls horizontally. On
  reviewed rows **Int** is the interval the previous review scheduled
  (`previous_scheduled_interval_seconds`) — the interval the card was on when
  the repetition happened; on **Next** it remains the last review's
  `scheduled_interval_seconds`. The Next row
  stays pinned under the header, and the resizable table scrolls older rows. Focus and Theater cover the shell, so their visible card
  owns Alt+H even if another control still holds focus. The backend adds cumulative reps/lapses,
  postponements since the previous review, the previous scheduled interval, the review type,
  the stability and difficulty written by that review, and the retrievability evaluated by
  `fsrs_core` just before the answer with the preset weights recorded on that review.
  Nothing is written.
- **Card actions:** a three-dot button sits in the card's bottom bar and opens a shared
  tabbed dialog (shell `CardActionsMenu`) — **Card**, **Note**, **Deck**, and **Media** —
  with a fixed tab strip and one scrolling panel (ADR 0104). Review and the Notes/Browser
  editor use the same dialog. **Card** carries undo grade, bury, skip, reset, reschedule,
  suspend, review history (Alt+H), forget (placeholder), copy card ID, assistant, and
  delete card; **Note** carries edit, mark, bury, suspend, create copy, copy note GUID, and
  delete note. Assistant is a sub-view of Card with a Back item. Card info and previous
  card info stay outside the menu (the editor keeps Card info on **S** / **Alt+S**).
  Importance and Retention live in the Card properties menu (**P**), not in Card actions;
  **Media** holds the audio placeholders. In the editor the menu targets the previewed
  saved card: **Undo grade** and **Skip…** stay visible but disabled with explanatory
  titles, while the remaining actions are wired to the same backend calls as Review.
  The Deck tab's first item is **Options**; it opens Deck Options as a floating,
  resizable in-app window owned by the requesting panel (Review or the editor's owning
  Notes/Browser panel through `deck.optionsWindowRequested`). In Review the reviewer is
  paused while it is open, and closing it returns focus to the
  same Review pane and fully restarts the current repetition: question side, cleared
  typed input and multiple-choice selection, and the timer at zero. An answered
  multiple-choice presentation is re-served. Deck-row **Options** still opens the normal
  Dockview Deck Options pane.
  The shared flag button beside the ⋯ trigger opens the six-color palette (red,
  orange, green, blue, yellow, white) on a left click and clears the flag on a right
  click; double-click, ArrowDown, or **F** also opens it (ADR 0100). While it is open,
  each further **F** advances the highlight through the colors and **No flag**, and
  **Space** or **Enter** applies the highlighted choice. The kicker shows the flag as a
  small filled flag glyph in the flag's color. The Card actions menu no longer repeats
  the flag row.
  Entries whose backend is not built yet stay laid out but disabled with a
  `soon` hint (Forget card). Delete card soft-deletes that card and
  keeps the note while other cards remain; deleting a note's last card deletes the note
  too. Delete note removes the whole note. Importance (tier a/b/c; **Use note importance**
  clears the card override) and Retention (a card override in 80–95% or Inherit) live in
  the Card properties menu (**P**), not in Card actions. The popover floats above the
  trigger and never reflows the card. Actions that remove the current card call the
  session skip endpoint so the queue advances without a review log. `Edit note` (or the
  **E** key during review) emits
  `note.editRequested`; the shell focuses the Notes panel (opening it with a `noteId`
  config when absent) and remembers Review as the editor's origin. Closing that editor by
  any path — its Close action, Ctrl/Cmd+W, Close pane, or a detached editor window — returns
  to Review with the same card. During the graded **Next card** pause the return keeps the
  graded card and the queue advance the pause is holding, so the next card appears only when
  Next card is pressed. The return record carries the queue mode (session, stream, or an
  ad-hoc/cram request), the card's side and typed input, and the graded pause across the
  Review remount.
- **Undo the last grade (ADR 0164, ADR 0189):** the Card tab starts with **Undo grade**,
  enabled only while this pane holds the latest grade and labelled with its rating. Undo
  lives only in the card menu; there is no header button or icon, so a rating is a
  deliberate action. It works on the current card, during the graded pause, and
  after the next card is shown; the server restores the graded card, and
  the pane returns to that card with a fresh question side, cleared typed answer and
  multiple-choice selection, a reset timer, and its Stats pane refreshed. The review leaves
  history, statistics, session counts, the daily allowance, and exports. Undo is available
  for stream reviews and for an active or paused session; a session that this review
  completed is reopened, but a manually ended session refuses; once any newer session
  exists, the server refuses the older session's grades. Starting a different session
  retires the item, and the menu emits `review.undone` so the other panels refresh.
  The same action is available in the card menu of a past card in the comparison trail:
  the entry is removable only when it wrote a review log (not Cram practice or a guest
  batch) and no later trail grade for the same card supersedes it; undoing leaves the
  comparison, removes that exact trail entry, and returns to the restored card. The
  server still owns the latest-review, after-state, and session checks.
- **Focus and Theater (ADR 0200):** the Review header's **Focus** button makes the mounted
  panel a fixed full-window surface. **Theater** renders the same Review surface inside a
  borderless in-app `FloatingWindow` over a dark scrim: centered at 60% screen width (or the
  configured maximum) and 80% height, movable by its grip, and resizable from its corner.
  Settings → Appearance → **Review theater** stores backdrop transparency (default 30%) and
  maximum width (default 60%) profile-locally; the open window follows changes. Neither mode
  writes the Dockview layout, card, queue, or session, so exiting restores the same card,
  answer side, typed text, timer, and session. **O**/**T** toggle them while Review is
  active, the command palette offers enter/exit commands, and Escape follows the review
  hierarchy while overlays and the graded pause keep Escape first: answer → question, then
  the Overview summary inside the same mode (ADR 0275). **Study Now**, **Open review**, and
  **Ctrl/Cmd+L** resume Review still in Focus or Theater. Escape on the summary exits the mode and leaves
  the normal Overview. A primary-button press outside the Theater window also exits it,
  like `FloatingWindow`'s outside-press dismissal for image viewers; presses inside a context
  menu opened from that window (such as the selection menu) do not count as outside. Every presentation mode
  uses the same slim chrome: the card fills the surface edge to edge, the kicker and count
  chip share one header row, and the card state/importance and timer dock along the action
  bar's bottom edge for the live card, a peeked card, and with the stats sidebar open.
  A session-only shell store owns the active mode and hands it between Review and the
  Overview summary without passing through Normal. Review warms the Overview panel chunk,
  and a panel loading under Focus or Theater keeps the same presented surface up, so the
  swap never flashes the shell or drops the scrim. An inactive pane renders normally, and
  the mode reapplies when the pane is active again, including after the Notes editor or
  another child pane replaced it (ADR 0239). The shared surface traps Tab inside the
  presented pane (including the Theater window's close control) only while the pane is
  active.
- **Review action bar:** one fixed bottom slot holds the primary action in every state —
  **Next card** after a rating, **Show answer** on the front,
  and the four ratings on the answer side. The rating row is centered and capped at four
  120px buttons at 38px tall in a 480px slot; the single button matches the row's width
  and height, and the flag, card-properties, and card-actions controls sit beside it. The
  card state and importance dock at the bottom left of the slot and the timer at the
  bottom right, on the buttons' baseline. The slot stays put while the card
  content scrolls above it. The four buttons use a profile-local grading style from
  Settings → Appearance → **Grading buttons** — **Tinted fill**, **Soft wash** (default), or
  **Tinted outline**. The fixed Again/Hard/Good/Easy hues mix with the active theme
  surfaces, so the choice is independent of the color theme; labels and intervals are
  centered. The single **Next card** / **Show answer** slot follows the same style with the
  theme accent.
- **Settings:** study time zone (a grouped select of common IANA zones; a new
  profile adopts the device zone, with UTC as the fallback) and day-start hour,
  default preset, preset retention/daily
  limits, card retention choices (one to five whole percentages 80–97; defaults 80, 85,
  90, 95, 97), and importance labels use the content APIs. The importance section edits the
  three global rows (label and value 1.0–9.9) and rejects a save that breaks a > b > c. The
  card properties menu's retention
  submenu lists only the configured choices, lowest to highest, plus Inherit. Study also
  carries the profile-local **Next card** preference.
- **Settings layout and themes:** the panel is a two-column surface: a category list
  (Appearance, Study, Keyboard shortcuts, Scheduling tools, Review & search, Assistant &
  automation, Data & backups, Profile) that highlights the section in view and jumps to it
  on click, and a scrolling content column of card-style sections. **Keyboard shortcuts**
  lists the active bindings (Show answer, the configured rating keys, Next card, Alt+B for
  Bury card, E for Edit note, O/T for Focus and Theater, and Escape for the review
  hierarchy) and groups the card and remaining note, deck/media, and assistant menu actions
  that have no binding yet as "Not assigned" placeholders. Appearance offers 32 palettes in five picker sections: **Essentials**
  (System, Default Dark, Default Light), **Popular dark** (One Dark, Dracula, Catppuccin
  Mocha, Tokyo Night, Nord, Gruvbox Dark, Rosé Pine), **More dark** (Catppuccin Macchiato,
  Catppuccin Frappé, Rosé Pine Moon, Everforest Dark, Kanagawa, Night Owl, Ayu Mirage,
  Solarized Dark, GitHub Dark, Monokai), **Popular light** (Catppuccin Latte, Solarized
  Light, GitHub Light), and **More light** (Rosé Pine Dawn, Everforest Light, Ayu Light,
  Atom One Light, Gruvbox Light, Nord Light, Quiet Light, Material Lighter, Blue Topaz,
  Things). The supplementary palettes are adapted from popular editor and Obsidian themes.
  Each is shown as a miniature rendered with the real tokens. Palettes live in
  `src/styles/tokens.css` under `[data-theme]`; the choice is
  profile-local under `fsrs-cards.theme.v1`, applies immediately to the document and every
  registered detached window, follows the operating system for System, and never reaches
  the backend or the library. Appearance also offers a profile-local **Card text size**
  from 25% to 400% (default 100%), stored under `fsrs-cards.card-font-scale.v1`. The
  card faces start at `1em`; `--card-font-scale` multiplies that base, so template CSS
  can still override it. Ctrl/Cmd + `+`/`-` step the scale by 5%, Ctrl/Cmd + 0 resets it,
  and Ctrl/Cmd + wheel steps it; a card surface that consumes the wheel or key first
  (the Media Library grid, an image viewer) wins. The scale reaches Review, both editor
  previews, the template preview, and detached windows. Each palette tunes `text-primary`, `text-secondary`, and
  `text-muted` to at least WCAG AA (4.5:1) on every surface it is used on, keeps the three
  levels ordered, and provides `--accent-text` for accent-colored text and icons so the
  button accent (`--accent`) can stay a solid background color. Input placeholders follow
  `--text-muted`, and `--danger`, `--success`, and `--warning` are text-safe on the card
  and input surfaces. `tests/themeTokens.test.ts` guards these token pairs for every
  palette; `e2e/theme-contrast.spec.ts` audits the rendered shell, sidebars, panels,
  menus, and dialogs, and accepts `AUDIT_THEMES` to cover more than the default light
  theme. Assistant & automation also hosts the profile-local **Note editor tag
  suggestions** checkbox and **Media Library tag suggestions** section
  (`fsrs-cards.tag-suggestions.v1`, both default on). The media section adds maximum chips,
  semantic matching, similarity threshold, semantic-only cap, context-note count, and a
  reset action; dependent controls disable when suggestions or semantics are off.
- Ahead is a mode on the current session, not a separate panel. Before an ahead block show
  a warning (configurable). After the queue empties, offer the ahead prompt only when
  enabled.
- **Statistics:** combined totals plus a kind filter/breakdown (normal, weighted, ahead,
  filtered) and a reviewed-ahead count.
- **Graphics Statistics:** the `graphics-statistics` panel reports from
  `GET /v1/stats/graphics`. Its toolbar sets deck scope (collection or one deck subtree),
  the browser search grammar, and last-12-months/all-history for the calendar; each graph
  keeps its own range control, and the ⋯ menu offers Refresh and Reset graph options. The
  grid holds Today, Future Due (backlog and cumulative line), Calendar, Reviews
  (count/time), Card Counts (with a suspended/buried split), Review Intervals, Card
  Stability, Card Difficulty, Card Retrievability, Retention (Young/Mature/All), Hourly
  Breakdown (counts plus success-rate line), Answer Buttons, and Added. Settings →
  Statistics is a compact card grid grouped by tab: each card shows the tab's description,
  a visible/total count, and its graphs as checkboxes; a summary line shows the total
  visible and **Show all graphs** restores every graph. The grid uses three columns at the
  Settings content width and collapses to two or one in a narrow pane. The choice is
  stored in this browser profile under `fsrs-cards.statistics.visible-graphs.v1`, applies
  immediately through `statistics.visibilityChanged`, and never deletes data. The panel
  splits into six tabs — **Calendar**; **Workload** (Today, Added, Future Due);
  **Collection** (Card Counts, Reviews); **Retention** (Retention, Review Intervals);
  **Card Memory** (Card Stability, Card Difficulty, Card Retrievability); and **Review
  Habits** (Hourly Breakdown, Answer Buttons). Each graph has a drag grip and
  Alt+Left/Right keyboard movement, reordering only within its tab; the active tab and each
  tab's order persist under `fsrs-cards.statistics.active-tab.v1` and
  `fsrs-cards.statistics.graph-order.v1`. A tab with every graph hidden shows an
  instruction instead of a blank page, and the ⋯ menu resets options or the order.
- **Simulation:** the `simulation` activity (and **Open Simulation panel** in the command
  palette) opens a read-only panel backed by `POST /v1/simulation/forecast` and
  `POST /v1/simulation/retention`. Scope is the whole active collection or one deck subtree,
  optionally intersected with a Browser query; suspended, buried, and soft-deleted cards are
  always excluded. Controls set the horizon, Good/Profile outcomes, Schedule/Upstream engine,
  seed, and replicates. The Schedule result renders new/learning/review bars plus the static
  due overlay, totals/mean/peak/time, overloaded days, and an explicit
  truncated/backlog/pending-new warning; Upstream is labelled separately and never averaged
  with Schedule (its static overlay is not shown). Retention runs a scheduled grid against a
  daily minutes budget and shows per-retention workload, feasibility, and the highest
  feasible retention. The panel auto-runs once on open, then requires **Run forecast** after
  a control change; a result carries the submitted signature and data epoch, so a late
  response is discarded and cards/reviews/settings/library/deck events mark the result stale
  without refetching. Nothing is saved and no scheduling state changes.
- **Overview:** the Decks sidebar's **Open Overview panel** menu item opens or focuses
  the `overview` panel without changing its scope; clicking a deck/tag/Today row also
  re-scopes and opens it. The panel is collection-scoped by default and can be re-scoped to any
  deck by clicking it; it is laid out as a centered column sized
  just past the review calendar's natural width (not the full pane). The header row
  (OVERVIEW left, Study Now right) shares that centered column, aligning both edges with
  the summary border; the summary card below spans the column while its content keeps the
  Deck Summary's 420px layout (`All Decks` New/Learning/Due/Review, Mature/Young,
  Learned/Unseen, Total with percentages, Done in/on); the study widget and heatmap widget
  share the column width. The Deck Summary's Due row is the due-review count and uses the
  light-red Due color; Review is the full review-state count (Mature + Young) and uses
  light green. Learning, Review, and Due count cards due before the next
  study-day start (ADR 0087), so a scoped Today bucket shows the same Review figure in its
  workload rows as its Total. The study widget shows today's studied cards/time, seconds
  per card, cards per minute,
  estimated minutes remaining, the New/Learn/Reviews/Due/Total counters (New blue, Learn
  yellow, Reviews green, Due red, Total neutral), and
  total/past-week study time. The heatmap widget renders the last 365 study days as a
  Sunday-first week grid (levels scaled to the year's maximum) with daily average, days
  learned, and longest/current streaks. Clicking a deck sets the shared overview
  scope: the summary title becomes the deck path and the counts, done estimate, study
  widget, heatmap, and Study Now all follow that deck's subtree. Clicking a tag sets a
  query scope instead: `GET /v1/stats/overview?query=tag:…` filters the same report to the
  matching cards (including descendant tags), the summary title uses the tag path, and
  Add opens the editor with no deck preselected. **Add**, beside Study Now, is shown in
  every scope; it opens the Notes editor in the central workspace on a new note,
  preselecting the scoped deck when one is set, and raises the editor's window when the
  Notes pane is detached. If that detached window is gone, a fresh editor opens in the
  grid. **← All
  Decks** returns to the collection and also clears the deck and tag highlights.
  Deck/all Study Now scopes the sessionless review stream and pauses a running set instead
  of refusing; ADR 0045's one-running-set rule keeps it resumable from Session History. A
  query-scoped Study Now starts a Standard ad-hoc review over the query with New cards
  included; it creates no session and leaves a running set untouched. **Ctrl/Cmd+L** is
  the global form of the same action: it resumes the running set when one is active,
  otherwise starts the last Overview scope (a query as ad-hoc, a deck/All decks as the
  stream), leaves a live card already on screen untouched, and returns from a past card
  in the comparison trail to the live card (the same target as Right at the trail's end,
  restoring the held clock). It never pauses a set and never
  resumes a paused one; paused sets remain a Session History action. A deck, tag, or All
  decks click moves focus into the Overview once its scoped report is ready; while it is
  the active pane and focus is on its content (or the page body), Space or Enter runs the
  same action as **Study Now**. Focused controls keep their own keys, and the shortcut
  follows the same repeat, modifier, and modal guards. Neither widget changes scheduling
  state. A separate
  `deck-summary` panel type remains registered but is not bound to a deck click; the
  Overview is the deck companion.

## Pronunciation

Review's Pronunciation Helper is presentational and local-only. Preferences (enabled,
language, voice, speed, pre-playback delay) live in `profileStorage()` beside the Theater
preferences; no backend settings row exists. `usePronounce` fetches
`GET /v1/pronunciation/status`, sends the selected text or word to
`POST /v1/pronunciation`, and plays the returned WAV after the configured pause, measured
from the gesture. The backend normalizes the text. `pronunciationPlayback` is a shell
singleton, so only one Review pane speaks; each pane owns the audio and pending request it
starts, so another pane's card change, unmount, or Escape does not stop it, while a new
gesture takes over the output. The gestures are Ctrl/Cmd+double-click on card text and a
**Pronounce** item on a selection context menu; links, inputs, and media controls are
excluded, and Ctrl/Cmd-click on links is suppressed while the helper is enabled. Cards,
notes, and review history are never touched. The backend `pronunciation` module owns
synthesis and its disposable cache; the catalog version includes the selected speaker so
the WAV cache cannot replay another speaker.

Custom words are a plain `custom-words.txt` beside the voice folders, not a pack or a
database. `FileCustomWords` reads `word<TAB>IPA` lines and `PronunciationService` wraps
whole-word matches in Piper's `[[...]]` block before the cache key and synthesis; the
transformed text is also the cache identity, so editing an entry invalidates only that
speech. The IPA syllabifier inserts word boundaries before stressed syllables when the
entry has no spaces, which is what keeps `ˈθaɪəˌzaɪd` from collapsing back to the wrong
default. Settings reads and writes the same file through the pronunciation API; the file
is shared by profiles and is not part of the library backup. See ADR 0236.

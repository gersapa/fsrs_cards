/**
 * The keyboard shortcuts shown in Settings → Keyboard shortcuts.
 *
 * Only bindings that exist today carry a key. Actions that live in the Review
 * card actions menu but have no binding yet are listed as placeholders so the
 * pane grows a section at a time instead of being rewritten.
 */

export interface ShortcutEntry {
  action: string;
  /** The binding, or null when the action is listed but unassigned. */
  keys: string | null;
  /** Optional clarification shown after the keys. */
  note?: string;
}

export interface ShortcutSection {
  id: string;
  title: string;
  description: string;
  entries: ShortcutEntry[];
}

export type RatingKeys = Record<1 | 2 | 3 | 4, string>;

function planned(action: string): ShortcutEntry {
  return { action, keys: null };
}

export function buildKeyboardShortcuts(
  ratingKeys: RatingKeys,
): ShortcutSection[] {
  return [
    {
      id: "review",
      title: "During review",
      description:
        "Bindings that work on the Review card. Rating keys are edited under Study → Review shortcuts.",
      entries: [
        { action: "Show answer", keys: "Space / Enter" },
        { action: "Rate Again", keys: ratingKeys[1] },
        { action: "Rate Hard", keys: ratingKeys[2] },
        {
          action: "Rate Good",
          keys: ratingKeys[3],
          note: "also Space / Enter on the answer side",
        },
        { action: "Rate Easy", keys: ratingKeys[4] },
        { action: "Next card after a rating", keys: "Space / Enter" },
        { action: "Bury card", keys: "Alt+B" },
        { action: "Copy card contents", keys: "Alt+C" },
        { action: "Focus mode", keys: "O" },
        { action: "Theater mode", keys: "T" },
        {
          action: "Scroll card to top",
          keys: "Home",
          note: "also on a past card in the history trail",
        },
        {
          action: "Scroll card to bottom",
          keys: "End",
          note: "also on a past card in the history trail",
        },
        {
          action: "Scroll card a page up",
          keys: "PageUp",
          note: "also on a past card in the history trail",
        },
        {
          action: "Scroll card a page down",
          keys: "PageDown",
          note: "also on a past card in the history trail",
        },
        {
          action: "Review history",
          keys: "Alt+H",
          note: "also in Browse, Quick Search, and the note editor",
        },
        {
          action: "Older graded card",
          keys: "Ctrl+← / Cmd+←",
          note: "read-only comparison on both sides of the card",
        },
        {
          action: "Newer graded card or return to current",
          keys: "Ctrl+→ / Cmd+→",
        },
        {
          action: "Flip past card side",
          keys: "Space / Enter",
          note: "while comparing an earlier card",
        },
        {
          action: "Review navigation",
          keys: "Escape",
          note: "past card → current; answer → question; question side or graded pause → Overview; leaves Focus/Theater first",
        },
      ],
    },
    {
      id: "capture",
      title: "Capture",
      description:
        "Open the quick note window from any pane, preview, or dialog without leaving what you were doing.",
      entries: [
        {
          action: "Open Quick Add (Fast Add)",
          keys: "Ctrl+Alt+N",
          note: "Cmd+Alt+N on macOS; app-scoped, ignores AltGr, and pauses Review's clock while open",
        },
      ],
    },
    {
      id: "editing",
      title: "Saving and closing",
      description:
        "Ctrl/Cmd chords for the focused editor or window. A surface that owns focus handles the chord; Ctrl+W asks before discarding unsaved changes.",
      entries: [
        {
          action: "Save the focused editor",
          keys: "Ctrl+S",
          note: "also Cmd+S on macOS; note, note type, profile, and Fast Add",
        },
        {
          action: "Close the focused editor or window",
          keys: "Ctrl+W",
          note: "also Cmd+W on macOS; works like the close button",
        },
      ],
    },
    {
      id: "card-tools",
      title: "Card tools",
      description:
        "Work in the note editor and during review. Hold Alt for the same key while typing or when a rating key owns the plain letter.",
      entries: [
        {
          action: "Open the flag palette",
          keys: "F",
          note: "F again advances while open; Space or Enter applies; Alt+F while typing; right-click the flag clears it",
        },
        { action: "Open Card properties", keys: "P", note: "Alt+P while typing" },
        { action: "Open Card actions", keys: "M", note: "Alt+M while typing" },
        {
          action: "Open card stats",
          keys: "S",
          note: "Alt+S while typing; Review shows Stats, the editors show Card info",
        },
      ],
    },
    {
      id: "overview",
      title: "Overview",
      description: "Keys for study and while the Overview pane is active.",
      entries: [
        {
          action: "Start or resume repetitions",
          keys: "Ctrl+L / Cmd+L",
          note: "from any pane; resumes the running set or starts the last Overview scope (desktop window; browsers reserve this chord)",
        },
        {
          action: "Study Now",
          keys: "Space / Enter",
          note: "when the Overview pane is active",
        },
      ],
    },
    {
      id: "card",
      title: "Card actions",
      description:
        "Card menu actions. U, B, and R work only while Card actions is open on its Card tab.",
      entries: [
        {
          action: "Undo grade",
          keys: "U",
          note: "while Card actions is open",
        },
        {
          action: "Bury card",
          keys: "B",
          note: "while Card actions is open",
        },
        {
          action: "Reschedule",
          keys: "R",
          note: "while Card actions is open; disabled for new cards",
        },
        planned("Reset card to new"),
        planned("Set due date"),
        planned("Suspend card"),
        planned("Forget card"),
        planned("Priority"),
        planned("Delete card"),
      ],
    },
    {
      id: "note",
      title: "Note actions",
      description:
        "Note menu actions. Edit note works during review; the rest are placeholders.",
      entries: [
        { action: "Edit note", keys: "E", note: "while reviewing" },
        planned("Mark note"),
        planned("Bury note"),
        planned("Suspend note"),
        planned("Create copy"),
        planned("Delete note"),
      ],
    },
    {
      id: "deck-media",
      title: "Deck and media",
      description: "Deck and audio menu actions that have no shortcut yet.",
      entries: [
        planned("Deck options"),
        planned("Replay audio"),
        planned("Pause audio"),
        planned("Audio -5s"),
        planned("Audio +5s"),
        planned("Record own voice"),
        planned("Replay own voice"),
      ],
    },
    {
      id: "assistant",
      title: "Assistant",
      description: "Assistant actions on the card that have no shortcut yet.",
      entries: [planned("Explain this card"), planned("Rewrite for clarity")],
    },
  ];
}

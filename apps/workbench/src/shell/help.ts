/**
 * Online help topics. Dialogs carry a question-mark icon instead of a Help
 * button: hovering shows a one-line hint in the status bar, clicking opens the
 * matching documentation page in the user's browser.
 */

const HELP_BASE_URL = "https://github.com/gersapa/fsrs_cards/blob/master/docs/help";

export type HelpTopic =
  | "browse"
  | "review"
  | "decks"
  | "history"
  | "fast-add"
  | "statistics"
  | "settings"
  | "note-types"
  | "note-editor"
  | "card-types"
  | "graphics-statistics"
  | "fsrs-stats"
  | "transfer"
  | "assistant"
  | "media"
  | "profiles"
  | "pronunciation"
  | "simulation"
  | "revision-simulator"
  | "backups"
  | "recycle-bin"
  | "documents"
  | "capture-shortcuts"
  | "keyboard-shortcuts";

export function helpUrl(topic: HelpTopic): string {
  return `${HELP_BASE_URL}/${topic}.md`;
}

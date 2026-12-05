import {
  buildKeyboardShortcuts,
  type RatingKeys,
  type ShortcutEntry,
} from "./keyboardShortcuts";
import styles from "./KeyboardShortcutsSection.module.css";
import panelStyles from "./SettingsPanel.module.css";

function KeyCaps({ keys }: { keys: string }) {
  return (
    <span className={styles.keys}>
      {keys.split(" / ").map((key) => (
        <kbd className={styles.key} key={key}>
          {key}
        </kbd>
      ))}
    </span>
  );
}

function ShortcutRow({ entry }: { entry: ShortcutEntry }) {
  return (
    <li className={styles.row}>
      <span>
        {entry.action}
        {entry.note ? <span className={styles.note}>{entry.note}</span> : null}
      </span>
      {entry.keys ? (
        <KeyCaps keys={entry.keys} />
      ) : (
        <span className={styles.planned}>Not assigned</span>
      )}
    </li>
  );
}

/**
 * Settings → Keyboard shortcuts. Active bindings come first; the card, note,
 * deck, media, and assistant actions that only exist in the Review menu are
 * listed as placeholders, grouped so a binding can be added to its section
 * without reorganizing the pane.
 */
export function KeyboardShortcutsSection({ ratingKeys }: { ratingKeys: RatingKeys }) {
  const sections = buildKeyboardShortcuts(ratingKeys);
  return (
    <section className={panelStyles.block} data-testid="keyboard-shortcuts">
      <p className={panelStyles.blockHint}>
        Keys that work on the Review card and in the focused editor, followed by
        the card, note, deck, media, and assistant actions that have no binding
        yet. Placeholders are listed for future assignment.
      </p>
      {sections.map((section) => (
        <div
          className={styles.group}
          key={section.id}
          data-testid={`shortcut-group-${section.id}`}
        >
          <h3 className={styles.groupTitle}>{section.title}</h3>
          <p className={styles.groupHint}>{section.description}</p>
          <ul className={styles.list}>
            {section.entries.map((entry) => (
              <ShortcutRow entry={entry} key={entry.action} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

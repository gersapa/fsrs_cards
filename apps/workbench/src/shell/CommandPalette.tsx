import { useMemo, useRef, useState } from "react";

import styles from "./CommandPalette.module.css";
import { isCloseShortcutEvent } from "./saveShortcut";
import { useFocusTrap } from "./useFocusTrap";

export interface WorkbenchCommand {
  id: string;
  label: string;
  group: string;
  run: () => void;
}

export function CommandPalette({
  commands,
  onClose,
}: {
  commands: WorkbenchCommand[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const paletteRef = useRef<HTMLDivElement>(null);
  useFocusTrap(paletteRef, onClose);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return commands;
    }
    return commands.filter((command) => command.label.toLowerCase().includes(needle));
  }, [commands, query]);

  function run(command: WorkbenchCommand | undefined) {
    if (!command) {
      return;
    }
    command.run();
    onClose();
  }

  return (
    <div className={styles.backdrop} role="presentation" onMouseDown={onClose}>
      <div
        ref={paletteRef}
        className={styles.palette}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (!isCloseShortcutEvent(event)) {
            return;
          }
          event.preventDefault();
          onClose();
        }}
      >
        <input
          className={styles.input}
          placeholder="Type a command…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              // The focus trap restores focus to the trigger as this unmounts;
              // without preventing the default action, the same Enter
              // re-activates it and mounts a second empty palette.
              event.preventDefault();
              run(filtered[0]);
            }
          }}
        />
        <ul className={styles.list}>
          {filtered.map((command) => (
            <li key={command.id}>
              <button className={styles.item} type="button" onClick={() => run(command)}>
                <span>{command.label}</span>
                <span className={styles.group}>{command.group}</span>
              </button>
            </li>
          ))}
          {filtered.length === 0 ? <li className={styles.empty}>No matching commands.</li> : null}
        </ul>
      </div>
    </div>
  );
}

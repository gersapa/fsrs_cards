import { useEffect, useRef, useState } from "react";

import styles from "./CardActionsMenu.module.css";

const FLAG_NAMES = [
  "Red",
  "Orange",
  "Green",
  "Blue",
  "Pink",
  "Turquoise",
  "Purple",
] as const;

const FALLBACK_PRIORITY_LABELS = [
  { priority: 5, label: "Very high" },
  { priority: 4, label: "High" },
  { priority: 3, label: "Normal" },
  { priority: 2, label: "Low" },
  { priority: 1, label: "Very low" },
];

export interface CardActionsMenuProps {
  cardState: number;
  flag: number;
  buried: boolean;
  suspended: boolean;
  noteSuspended: boolean;
  marked: boolean;
  priority: number;
  priorityLabels: Array<{ priority: number; label: string }>;
  retention: { retention: number; source: string } | null;
  retentionOptions: number[];
  busy: boolean;
  onFlag: (flag: number) => void;
  onBuryCard: () => void;
  onResetCard: () => void;
  onDeleteCard: () => void;
  onSetDueDate: (body: { days: number } | { date: string }) => void;
  onToggleSuspend: () => void;
  onCardInfo: () => void;
  onPreviousCardInfo: (() => void) | null;
  onEdit: () => void;
  onToggleMarked: () => void;
  onBuryNote: () => void;
  onToggleNoteSuspended: () => void;
  onCreateCopy: () => void;
  onDeleteNote: () => void;
  onPriority: (priority: number) => void;
  onRetention: (retention: number | null) => void;
}

type View = "menu" | "flag" | "due" | "priority" | "retention";

export function CardActionsMenu(props: CardActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("menu");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [days, setDays] = useState("3");
  const [date, setDate] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setView("menu");
      setConfirmDelete(false);
      setConfirmDeleteCard(false);
      setConfirmReset(false);
      setDate("");
      setDays("3");
    }
  }, [open]);

  function close() {
    setOpen(false);
  }

  function run(action: () => void) {
    action();
    close();
  }

  const dueDisabled = props.cardState === 0;
  const dueDays = Number(days);
  const dueValid =
    date !== "" || (days !== "" && Number.isInteger(dueDays) && dueDays >= 0);

  function applyDueDate() {
    if (date !== "") {
      props.onSetDueDate({ date });
    } else if (dueValid) {
      props.onSetDueDate({ days: dueDays });
    }
    close();
  }

  return (
    <div className={styles.anchor} ref={rootRef}>
      <button
        className={styles.trigger}
        type="button"
        aria-label="Card actions"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={props.busy}
        onClick={() => setOpen((current) => !current)}
      >
        ⋮
      </button>

      {open ? (
        <div className={styles.menu} role="menu" aria-label="Card actions">
          {view === "menu" ? (
            <>
              <div className={styles.section}>
                <p className={styles.sectionTitle}>Card</p>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => setView("flag")}
                >
                  <span>{props.flag ? `Flag: ${FLAG_NAMES[props.flag - 1]}` : "Flag card"}</span>
                  <span className={styles.itemArrow} aria-hidden="true">›</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onBuryCard)}
                >
                  <span>{props.buried ? "Bury until tomorrow (buried)" : "Bury card"}</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (confirmReset) {
                      run(props.onResetCard);
                    } else {
                      setConfirmReset(true);
                    }
                  }}
                >
                  <span>
                    {confirmReset ? "Confirm reset card" : "Reset card to new"}
                  </span>
                  {confirmReset ? null : <span className={styles.itemHint}>history kept</span>}
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  disabled={dueDisabled}
                  title={
                    dueDisabled
                      ? "New cards are introduced by the new-card limit."
                      : "Reschedule this card"
                  }
                  onClick={() => setView("due")}
                >
                  <span>Set due date…</span>
                  {dueDisabled ? <span className={styles.itemHint}>new</span> : null}
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onToggleSuspend)}
                >
                  <span>{props.suspended ? "Unsuspend card" : "Suspend card"}</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onCardInfo)}
                >
                  <span>Card info</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  disabled={props.onPreviousCardInfo === null}
                  onClick={() => {
                    props.onPreviousCardInfo?.();
                    close();
                  }}
                >
                  <span>Previous card info</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  disabled
                  title="Forget card is planned; it will set the card back to new while keeping its review history."
                >
                  <span>Forget card</span>
                  <span className={styles.itemHint}>soon</span>
                </button>
                <div className={styles.divider} />
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => setView("priority")}
                >
                  <span>Priority</span>
                  <span className={styles.itemHint}>
                    {props.priority}
                    <span className={styles.itemArrow} aria-hidden="true"> ›</span>
                  </span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => setView("retention")}
                >
                  <span>Retention</span>
                  <span className={styles.itemHint}>
                    {props.retention
                      ? `${Math.round(props.retention.retention * 100)}%`
                      : "—"}
                    <span className={styles.itemArrow} aria-hidden="true"> ›</span>
                  </span>
                </button>
                <div className={styles.divider} />
                <button
                  className={`${styles.item} ${styles.itemDanger}`}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (confirmDeleteCard) {
                      run(props.onDeleteCard);
                    } else {
                      setConfirmDeleteCard(true);
                    }
                  }}
                >
                  <span>
                    {confirmDeleteCard
                      ? "Confirm delete card"
                      : "Delete card"}
                  </span>
                  {confirmDeleteCard ? null : (
                    <span className={styles.itemHint}>last card deletes note</span>
                  )}
                </button>
              </div>

              <div className={styles.section}>
                <p className={styles.sectionTitle}>Note</p>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onEdit)}
                >
                  <span>Edit note</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onToggleMarked)}
                >
                  <span>{props.marked ? "Unmark note" : "Mark note"}</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onBuryNote)}
                >
                  <span>Bury note</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onToggleNoteSuspended)}
                >
                  <span>
                    {props.noteSuspended ? "Unsuspend note" : "Suspend note"}
                  </span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(props.onCreateCopy)}
                >
                  <span>Create copy</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  disabled
                  title="Changing the note type from the reviewer is planned; the Notes editor already does it."
                >
                  <span>Change note type…</span>
                  <span className={styles.itemHint}>soon</span>
                </button>
                <div className={styles.divider} />
                <button
                  className={`${styles.item} ${styles.itemDanger}`}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (confirmDelete) {
                      run(props.onDeleteNote);
                    } else {
                      setConfirmDelete(true);
                    }
                  }}
                >
                  <span>
                    {confirmDelete ? "Confirm delete note" : "Delete note"}
                  </span>
                </button>
              </div>
            </>
          ) : null}

          {view === "flag" ? (
            <div className={styles.section}>
              <p className={styles.sectionTitle}>Flag card</p>
              {props.flag ? (
                <button
                  className={styles.item}
                  type="button"
                  role="menuitem"
                  onClick={() => run(() => props.onFlag(0))}
                >
                  <span>Clear flag</span>
                </button>
              ) : null}
              <div className={styles.flagGrid}>
                {FLAG_NAMES.map((name, index) => {
                  const value = index + 1;
                  return (
                    <button
                      key={name}
                      className={styles.flagItem}
                      type="button"
                      role="menuitem"
                      onClick={() => run(() => props.onFlag(value))}
                    >
                      <span
                        className={`${styles.flagDot} ${styles[`flag${value}`]} ${
                          props.flag === value ? styles.flagCurrent : ""
                        }`}
                      />
                      <span>{name}</span>
                    </button>
                  );
                })}
              </div>
              <button
                className={styles.item}
                type="button"
                role="menuitem"
                onClick={() => setView("menu")}
              >
                <span className={styles.itemArrow} aria-hidden="true">‹</span>
                <span>Back</span>
              </button>
            </div>
          ) : null}

          {view === "priority" ? (
            <div className={styles.section}>
              <p className={styles.sectionTitle}>Priority</p>
              {(props.priorityLabels.length
                ? [...props.priorityLabels].sort(
                    (left, right) => right.priority - left.priority,
                  )
                : FALLBACK_PRIORITY_LABELS
              ).map((entry) => (
                <button
                  key={entry.priority}
                  className={styles.item}
                  type="button"
                  role="menuitemradio"
                  aria-checked={props.priority === entry.priority}
                  onClick={() => run(() => props.onPriority(entry.priority))}
                >
                  <span>{entry.label}</span>
                  <span className={styles.itemHint}>{entry.priority}</span>
                </button>
              ))}
              <button
                className={styles.item}
                type="button"
                role="menuitem"
                onClick={() => setView("menu")}
              >
                <span className={styles.itemArrow} aria-hidden="true">‹</span>
                <span>Back</span>
              </button>
            </div>
          ) : null}

          {view === "retention" ? (
            <div className={styles.section}>
              <p className={styles.sectionTitle}>Retention</p>
              <button
                className={styles.item}
                type="button"
                role="menuitemradio"
                aria-checked={props.retention?.source !== "card"}
                onClick={() => run(() => props.onRetention(null))}
              >
                <span>Inherit</span>
                <span className={styles.itemHint}>
                  {props.retention
                    ? `${Math.round(props.retention.retention * 100)}% (${props.retention.source})`
                    : "—"}
                </span>
              </button>
              <div className={styles.optionSeparator} />
              <div className={styles.optionGrid}>
                {[...props.retentionOptions]
                  .sort((left, right) => left - right)
                  .map((value) => {
                    const percent = Math.round(value * 100);
                    const current =
                      props.retention?.source === "card" &&
                      Math.round(props.retention.retention * 100) === percent;
                    return (
                      <button
                        key={percent}
                        className={styles.flagItem}
                        type="button"
                        role="menuitemradio"
                        aria-checked={current}
                        onClick={() => run(() => props.onRetention(value))}
                      >
                        <span>{percent}%</span>
                      </button>
                    );
                  })}
              </div>
              <button
                className={styles.item}
                type="button"
                role="menuitem"
                onClick={() => setView("menu")}
              >
                <span className={styles.itemArrow} aria-hidden="true">‹</span>
                <span>Back</span>
              </button>
            </div>
          ) : null}

          {view === "due" ? (
            <div className={styles.form}>
              <p className={styles.formTitle}>Set due date</p>
              <label className={styles.field}>
                In days
                <input
                  type="number"
                  min={0}
                  value={days}
                  onChange={(event) => setDays(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Or on a date
                <input
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <div className={styles.formActions}>
                <button
                  className={styles.ghost}
                  type="button"
                  onClick={() => setView("menu")}
                >
                  Cancel
                </button>
                <button
                  className={styles.primary}
                  type="button"
                  disabled={!dueValid}
                  onClick={applyDueDate}
                >
                  Apply
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

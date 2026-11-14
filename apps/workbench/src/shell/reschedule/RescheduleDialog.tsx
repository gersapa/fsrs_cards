import { useEffect, useRef, useState } from "react";

import { HelpButton } from "../HelpButton";
import { ownerDocumentOf, ownerWindowOf } from "../portalTarget";
import styles from "./RescheduleDialog.module.css";
import {
  RescheduleCalendar,
  type RescheduleRange,
} from "./RescheduleCalendar";
import {
  addDaysToDate,
  buildRescheduleChanges,
  daysBetweenDates,
  formatRelativeDue,
  parseRescheduleDuration,
  summarizeChanges,
  todayDayForCards,
  type RescheduleCard,
  type RescheduleChange,
  type RescheduleConfig,
} from "./rescheduleMath";

interface RescheduleDialogProps {
  cards: RescheduleCard[];
  onApply: (changes: RescheduleChange[]) => void;
  onApplyHistory: () => void;
  onClose: () => void;
}

type RescheduleMode = "history" | "target";
type Timing = "one-day" | "spread";
type Source = "days" | "calendar";

export function RescheduleDialog({
  cards,
  onApply,
  onApplyHistory,
  onClose,
}: RescheduleDialogProps) {
  // From history is the default: it recalculates each card's true due from the
  // current preset. Target date remains the explicit, user-chosen override.
  const [mode, setMode] = useState<RescheduleMode>("history");
  const [timing, setTiming] = useState<Timing>("one-day");
  const [source, setSource] = useState<Source>("days");
  const [durationInput, setDurationInput] = useState("");
  const [oneDayDate, setOneDayDate] = useState<string | null>(null);
  const [startInput, setStartInput] = useState("0d");
  const [rangeInput, setRangeInput] = useState("7");
  const [spreadRange, setSpreadRange] = useState<RescheduleRange | null>(null);
  const daysInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);

  const title = cards.length === 1 ? "Reschedule card" : "Reschedule cards";
  const todayDay = todayDayForCards(cards);
  const durationDays = parseRescheduleDuration(durationInput);
  const startDays = parseRescheduleDuration(startInput);
  const rangeDays = parsePositiveInteger(rangeInput);

  const oneDayConfig: RescheduleConfig | null =
    source === "calendar" && oneDayDate !== null
      ? { mode: "one-day", source: "calendar", date: oneDayDate }
      : durationDays !== null && durationDays >= 0
        ? { mode: "one-day", source: "days", days: durationDays }
        : null;

  const spreadPending =
    timing === "spread" &&
    source === "calendar" &&
    spreadRange !== null &&
    spreadRange.end === null;

  const spreadConfig: RescheduleConfig | null =
    source === "calendar" && spreadRange !== null && spreadRange.end !== null
      ? {
          mode: "spread",
          source: "calendar",
          startDate: spreadRange.start,
          rangeDays: daysBetweenDates(spreadRange.start, spreadRange.end) + 1,
        }
      : startDays !== null &&
          startDays >= 0 &&
          rangeDays !== null &&
          rangeDays >= 1
        ? {
            mode: "spread",
            source: "days",
            startDays,
            rangeDays,
          }
        : null;

  const config = timing === "one-day" ? oneDayConfig : spreadConfig;
  const changes =
    config === null ? [] : buildRescheduleChanges(cards, todayDay, config);
  const summary = summarizeChanges(changes);
  const newCards = cards.filter((card) => card.state === 0).length;
  const canApplyHistory = cards.length - newCards > 0;
  const canSpread = cards.length - newCards > 1;
  const hasMove = changes.some((change) => change.predicted !== "unchanged");
  const canApply = config !== null && !spreadPending && hasMove;
  const durationEmpty = durationInput.trim() === "";
  const spreadEmpty = startInput.trim() === "" || rangeInput.trim() === "";

  useEffect(() => {
    // The row menu restores focus while it unmounts, so focus the box on the
    // next task rather than relying on autofocus alone. Use the panel's window
    // so detached Browse panes focus their own copy.
    const element = dialogRef.current;
    if (element === null) {
      return;
    }
    const win = ownerWindowOf(element);
    const timer = win.setTimeout(() => daysInputRef.current?.focus(), 0);
    return () => win.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!canSpread) {
      setTiming("one-day");
    }
  }, [canSpread]);

  const calendarValue =
    timing === "one-day"
      ? source === "calendar"
        ? oneDayDate
        : durationDays !== null && durationDays >= 0
          ? addDaysToDate(todayDay, durationDays)
          : null
      : null;

  const calendarRange =
    timing === "spread"
      ? spreadRange !== null
        ? spreadRange
        : startDays !== null && startDays >= 0 && rangeDays !== null
          ? {
              start: addDaysToDate(todayDay, startDays),
              end: addDaysToDate(todayDay, startDays + rangeDays - 1),
            }
          : null
      : null;

  const helpHint = buildHelpHint(cards, mode);

  useEffect(() => {
    const element = dialogRef.current;
    if (element === null) {
      return;
    }
    const doc = ownerDocumentOf(element);
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    doc.addEventListener("keydown", handle);
    return () => doc.removeEventListener("keydown", handle);
  }, [onClose]);

  function pickOneDayDate(date: string) {
    setSource("calendar");
    setOneDayDate(date);
    setDurationInput(`${Math.max(0, daysBetweenDates(todayDay, date))}d`);
  }

  function pickSpreadRange(range: RescheduleRange | null) {
    setSource("calendar");
    setSpreadRange(range);
    if (range === null) {
      setStartInput("");
      setRangeInput("");
      return;
    }
    setStartInput(`${Math.max(0, daysBetweenDates(todayDay, range.start))}d`);
    if (range.end !== null) {
      setRangeInput(String(daysBetweenDates(range.start, range.end) + 1));
    }
  }

  function submit() {
    if (mode === "history") {
      if (!canApplyHistory) {
        return;
      }
      onApplyHistory();
      onClose();
      return;
    }
    if (!canApply) {
      return;
    }
    onApply(changes);
    onClose();
  }

  return (
    <div
      className={styles.backdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        ref={dialogRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <div className={styles.headerActions}>
            <HelpButton
              topic="browse"
              subject="Reschedule"
              hint={helpHint}
            />
            <button
              type="button"
              className={styles.close}
              aria-label="Close reschedule dialog"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <p className={styles.hint}>
          {mode === "history"
            ? "Recalculates each card's stability, difficulty, and due from its full review history under the current preset. No review log is written."
            : "Moves card(s) to a new due day. Each card is recorded as postponed or advanced."}
        </p>

        <div
          className={styles.timingToggle}
          role="group"
          aria-label="Reschedule mode"
        >
          <button
            type="button"
            className={`${styles.timingOption} ${
              mode === "history" ? styles.timingActive : ""
            }`}
            aria-pressed={mode === "history"}
            autoFocus={mode === "history"}
            onClick={() => setMode("history")}
          >
            From history
          </button>
          <button
            type="button"
            className={`${styles.timingOption} ${
              mode === "target" ? styles.timingActive : ""
            }`}
            aria-pressed={mode === "target"}
            onClick={() => setMode("target")}
          >
            Target date
          </button>
        </div>

        {mode === "target" ? (
          <>
            <div
              className={styles.timingToggle}
              role="group"
              aria-label="Reschedule timing"
            >
              <button
                type="button"
                className={`${styles.timingOption} ${
                  timing === "one-day" ? styles.timingActive : ""
                }`}
                aria-pressed={timing === "one-day"}
                onClick={() => setTiming("one-day")}
              >
                One day
              </button>
              <button
                type="button"
                className={`${styles.timingOption} ${
                  timing === "spread" ? styles.timingActive : ""
                }`}
                aria-pressed={timing === "spread"}
                disabled={!canSpread}
                title={
                  canSpread
                    ? undefined
                    : "Select more than one card to spread."
                }
                onClick={() => setTiming("spread")}
              >
                Spread
              </button>
            </div>

            {timing === "one-day" ? (
              <label className={styles.inlineField} htmlFor="reschedule-days">
                <span>How many days from today?</span>
                <input
                  id="reschedule-days"
                  ref={daysInputRef}
                  className={styles.durationInput}
                  type="text"
                  inputMode="text"
                  value={durationInput}
                  placeholder="3d"
                  autoFocus
                  onChange={(event) => {
                    setSource("days");
                    setDurationInput(event.target.value);
                  }}
                />
              </label>
            ) : (
              <div className={styles.spreadFields}>
                <label className={styles.inlineField} htmlFor="reschedule-start">
                  <span>Start in how many days?</span>
                  <input
                    id="reschedule-start"
                    className={styles.durationInput}
                    type="text"
                    inputMode="text"
                    value={startInput}
                    placeholder="0d"
                    autoFocus
                    onChange={(event) => {
                      setSource("days");
                      setStartInput(event.target.value);
                    }}
                  />
                </label>
                <label className={styles.inlineField} htmlFor="reschedule-range">
                  <span>Spread over how many days?</span>
                  <input
                    id="reschedule-range"
                    className={styles.numberInput}
                    type="number"
                    min={1}
                    step={1}
                    value={rangeInput}
                    onChange={(event) => {
                      setSource("days");
                      setRangeInput(event.target.value);
                    }}
                  />
                </label>
              </div>
            )}

            <RescheduleCalendar
              todayDay={todayDay}
              mode={timing}
              value={calendarValue}
              range={calendarRange}
              onChangeValue={pickOneDayDate}
              onChangeRange={pickSpreadRange}
            />

            <div className={styles.summary} aria-live="polite">
              {config === null || spreadPending ? (
                <span
                  className={
                    (timing === "one-day" && durationEmpty) ||
                    (timing === "spread" && spreadEmpty)
                      ? styles.summaryMuted
                      : styles.summaryError
                  }
                >
                  {timing === "one-day"
                    ? durationEmpty
                      ? "Enter a number of days — 3 or 3d."
                      : "Use a number of days or d, w, m, y — for example 3, 3d, 2w, 1.5m."
                    : spreadPending
                      ? "Pick an end day for the spread range."
                      : spreadEmpty
                        ? "Enter a start and a range of days."
                        : "Pick a valid start and range."}
                </span>
              ) : (
                <span>
                  {summary.postponed} postponed · {summary.advanced} advanced ·{" "}
                  {summary.unchanged} unchanged
                </span>
              )}
              {newCards > 0 ? (
                <span className={styles.summaryMuted}>
                  {newCards} new card{newCards === 1 ? "" : "s"} will be skipped.
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <div className={styles.summary} aria-live="polite">
            <span>
              {cards.length - newCards} card
              {cards.length - newCards === 1 ? "" : "s"} will be recalculated
              from their full review history.
            </span>
            {newCards > 0 ? (
              <span className={styles.summaryMuted}>
                {newCards} new card{newCards === 1 ? "" : "s"} will be skipped.
              </span>
            ) : null}
          </div>
        )}

        <div className={styles.actions}>
          <button
            type="submit"
            className={styles.primary}
            disabled={mode === "history" ? !canApplyHistory : !canApply}
          >
            Apply
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function parsePositiveInteger(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

function buildHelpHint(
  cards: RescheduleCard[],
  mode: RescheduleMode,
): string {
  if (mode === "history") {
    return (
      "Replays each card's entire review history under the current preset. " +
      "Stability, difficulty, and due are saved; no review log is written. " +
      "New cards are skipped."
    );
  }
  const format =
    "Short forms: d days · w weeks · m months (30 days) · y years (365 days). " +
    "Examples: 1d, 3w, 4m, 2.5m, 1y, 2y 3m. A bare number is days (3 = 3d).";
  const active = cards.filter((card) => card.state !== 0);
  if (active.length === 0) {
    return `${format} New cards cannot be rescheduled.`;
  }
  if (active.length === 1) {
    return `${format} This card is ${formatRelativeDue(active[0]!.daysUntilDue)}.`;
  }
  const overdue = active.filter((card) => card.daysUntilDue < 0).length;
  const dueToday = active.filter((card) => card.daysUntilDue === 0).length;
  const notDue = active.length - overdue - dueToday;
  return `${format} ${active.length} cards selected: ${overdue} overdue, ${dueToday} due today, ${notDue} not due.`;
}

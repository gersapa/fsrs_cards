import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import {
  addDays,
  buildCalendarWeeks,
  computeCellSize,
  formatDay,
  formatShortDay,
  invertOffDays,
  MAX_DAILY_ATTEMPTS,
  parseCap,
  rangeDays,
  summarizeWindow,
  toggleWeekday,
  validateWindow,
  WEEKDAY_LABELS,
  weekdayOf,
  weekendsOff,
  windowDays,
  type CalendarCell,
} from "./examCalendarMath";
import styles from "./ExamCalendar.module.css";

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export interface ExamCalendarProps {
  startDay: string;
  examAt: string;
  todayDay: string;
  dayStartHour: number;
  offDays: ReadonlySet<string>;
  dayCaps: Readonly<Record<string, string>>;
  onOffDaysChange: (next: Set<string>) => void;
  onDayCapInput: (day: string, value: string) => void;
}

type EditMode = "off" | "cap";

const MAX_HISTORY = 50;

export function ExamCalendar({
  startDay,
  examAt,
  todayDay,
  dayStartHour,
  offDays,
  dayCaps,
  onOffDaysChange,
  onDayCapInput,
}: ExamCalendarProps) {
  const [mode, setMode] = useState<EditMode>("off");
  const [focusedDay, setFocusedDay] = useState<string | null>(null);
  const [anchorDay, setAnchorDay] = useState<string | null>(null);
  const [cellSize, setCellSize] = useState(18);
  const [historySize, setHistorySize] = useState(0);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const offRef = useRef<Set<string>>(new Set(offDays));
  const historyRef = useRef<string[][]>([]);
  const dragRef = useRef<{ off: boolean; active: boolean } | null>(null);

  const validation = useMemo(
    () => validateWindow(startDay, examAt, todayDay, dayStartHour),
    [startDay, examAt, todayDay, dayStartHour],
  );
  const examDay = validation.examDay;
  const weeks = useMemo(
    () =>
      examDay === null
        ? []
        : buildCalendarWeeks(startDay, examDay, offDays),
    [startDay, examDay, offDays],
  );
  const summary = useMemo(
    () =>
      examDay === null
        ? null
        : summarizeWindow(startDay, examDay, offDays),
    [startDay, examDay, offDays],
  );

  useEffect(() => {
    offRef.current = new Set(offDays);
  }, [offDays]);

  useEffect(() => {
    const node = wrapRef.current;
    if (node === null) {
      return;
    }
    const update = () => {
      const next = computeCellSize(node.clientWidth, weeks.length);
      setCellSize((current) => (current === next ? current : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [weeks.length]);

  useEffect(() => {
    const endDrag = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    return () => {
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
    };
  }, []);

  const commitOff = (next: Set<string>) => {
    offRef.current = next;
    onOffDaysChange(next);
  };

  const pushHistory = () => {
    historyRef.current = [
      ...historyRef.current.slice(-(MAX_HISTORY - 1)),
      [...offRef.current].sort(),
    ];
    setHistorySize(historyRef.current.length);
  };

  const undo = () => {
    const previous = historyRef.current.pop();
    if (previous === undefined) {
      return;
    }
    setHistorySize(historyRef.current.length);
    commitOff(new Set(previous));
  };

  const setDayOff = (date: string, off: boolean) => {
    const next = new Set(offRef.current);
    if (off) {
      next.add(date);
    } else {
      next.delete(date);
    }
    commitOff(next);
  };

  const applyRange = (first: string, second: string) => {
    if (examDay === null) {
      return;
    }
    pushHistory();
    const targetOff = !offRef.current.has(second);
    const next = new Set(offRef.current);
    for (const day of rangeDays(first, second)) {
      if (day < startDay || day >= examDay) {
        continue;
      }
      if (targetOff) {
        next.add(day);
      } else {
        next.delete(day);
      }
    }
    commitOff(next);
    setAnchorDay(second);
  };

  const onCellPointerDown = (
    event: PointerEvent<HTMLButtonElement>,
    cell: CalendarCell,
  ) => {
    if (cell.position !== "window") {
      return;
    }
    event.preventDefault();
    event.currentTarget.focus();
    setFocusedDay(cell.date);
    if (mode === "cap") {
      setAnchorDay(cell.date);
      return;
    }
    if (event.shiftKey && anchorDay !== null) {
      applyRange(anchorDay, cell.date);
      return;
    }
    pushHistory();
    const targetOff = !offRef.current.has(cell.date);
    dragRef.current = { off: targetOff, active: true };
    setDayOff(cell.date, targetOff);
    setAnchorDay(cell.date);
  };

  const onCellPointerEnter = (cell: CalendarCell) => {
    if (dragRef.current === null || !dragRef.current.active) {
      return;
    }
    if (cell.position !== "window") {
      return;
    }
    if (offRef.current.has(cell.date) !== dragRef.current.off) {
      setDayOff(cell.date, dragRef.current.off);
    }
  };

  const moveFocus = (target: string) => {
    if (examDay === null) {
      return;
    }
    const clamped =
      target < startDay
        ? startDay
        : target >= examDay
          ? addDays(examDay, -1)
          : target;
    setFocusedDay(clamped);
    cellRefs.current.get(clamped)?.focus();
  };

  const onCellKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    cell: CalendarCell,
  ) => {
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        moveFocus(addDays(cell.date, -7));
        return;
      case "ArrowRight":
        event.preventDefault();
        moveFocus(addDays(cell.date, 7));
        return;
      case "ArrowUp":
        event.preventDefault();
        moveFocus(addDays(cell.date, -1));
        return;
      case "ArrowDown":
        event.preventDefault();
        moveFocus(addDays(cell.date, 1));
        return;
      case "Home":
        event.preventDefault();
        moveFocus(startDay);
        return;
      case "End":
        event.preventDefault();
        if (examDay !== null) {
          moveFocus(addDays(examDay, -1));
        }
        return;
      case " ":
      case "Enter":
        event.preventDefault();
        setFocusedDay(cell.date);
        if (mode === "cap") {
          return;
        }
        pushHistory();
        setDayOff(cell.date, !offRef.current.has(cell.date));
        setAnchorDay(cell.date);
        return;
      default:
        return;
    }
  };

  const toggleWeekdayRow = (weekday: number) => {
    if (examDay === null) {
      return;
    }
    const days = windowDays(startDay, examDay).filter(
      (day) => weekdayOf(day) === weekday,
    );
    if (days.length === 0) {
      return;
    }
    const allOff = days.every((day) => offRef.current.has(day));
    pushHistory();
    commitOff(
      toggleWeekday(startDay, examDay, offRef.current, weekday, !allOff),
    );
  };

  const applyPreset = (next: Set<string>) => {
    if (examDay === null) {
      return;
    }
    pushHistory();
    commitOff(next);
  };

  const clearCap = (day: string) => {
    onDayCapInput(day, "");
  };

  if (examDay === null || validation.errors.length > 0) {
    return (
      <div className={styles.invalid} data-testid="exam-calendar-invalid">
        {validation.errors[0] ?? "Choose the revision start and exam dates."}
        {validation.errors.length > 1 ? (
          <ul className={styles.invalidList}>
            {validation.errors.slice(1).map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  const gridStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${weeks.length}, ${cellSize}px)`,
    gridTemplateRows: `repeat(7, ${cellSize}px)`,
  };
  const headerStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${weeks.length}, ${cellSize}px)`,
  };
  const rovingDay =
    focusedDay !== null && focusedDay >= startDay && focusedDay < examDay
      ? focusedDay
      : startDay;
  const focusedInWindow =
    focusedDay !== null &&
    focusedDay >= startDay &&
    focusedDay < examDay;
  const focusedCap = focusedDay === null ? "" : (dayCaps[focusedDay] ?? "");

  return (
    <div className={styles.calendar} data-testid="exam-calendar">
      <div className={styles.toolbar}>
        <div
          className={styles.modes}
          role="group"
          aria-label="Calendar edit mode"
        >
          <button
            type="button"
            className={styles.modeButton}
            aria-pressed={mode === "off"}
            data-testid="exam-calendar-mode-off"
            onClick={() => setMode("off")}
          >
            Mark off days
          </button>
          <button
            type="button"
            className={styles.modeButton}
            aria-pressed={mode === "cap"}
            data-testid="exam-calendar-mode-cap"
            onClick={() => setMode("cap")}
          >
            Set day caps
          </button>
        </div>
        <p className={styles.hint}>
          {mode === "off"
            ? "Click or drag to mark days off. Shift-click marks a range."
            : "Click a day to give it its own attempt cap."}
        </p>
        <div className={styles.presets}>
          <button
            type="button"
            className={styles.presetButton}
            onClick={() =>
              applyPreset(
                weekendsOff(startDay, examDay, offRef.current),
              )
            }
          >
            Weekends off
          </button>
          <button
            type="button"
            className={styles.presetButton}
            onClick={() =>
              applyPreset(
                invertOffDays(startDay, examDay, offRef.current),
              )
            }
          >
            Invert
          </button>
          <button
            type="button"
            className={styles.presetButton}
            onClick={() => applyPreset(new Set())}
          >
            Clear off days
          </button>
          <button
            type="button"
            className={styles.presetButton}
            onClick={undo}
            disabled={historySize === 0}
          >
            Undo
          </button>
        </div>
      </div>

      <div className={styles.body} ref={wrapRef}>
        <div className={styles.weekdays}>
          <span className={styles.monthSpacer} aria-hidden="true" />
          {WEEKDAY_LABELS.map((label, index) => (
            <button
              key={label}
              type="button"
              className={styles.weekdayLabel}
              style={{ height: cellSize }}
              title={`Toggle all ${WEEKDAY_NAMES[index]} days`}
              aria-label={`Toggle all ${WEEKDAY_NAMES[index]} days`}
              onClick={() => toggleWeekdayRow(index)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={styles.scroll}>
          <div
            className={styles.months}
            style={headerStyle}
            aria-hidden="true"
          >
            {weeks.map((week) => (
              <span key={week.start} className={styles.monthLabel}>
                {week.monthLabel}
              </span>
            ))}
          </div>
          <div
            className={styles.grid}
            style={gridStyle}
            role="group"
            aria-label="Revision calendar"
            data-testid="exam-calendar-grid"
            ref={gridRef}
          >
            {weeks.flatMap((week) =>
              week.cells.map((cell) => {
                if (
                  cell.position === "before" ||
                  cell.position === "after"
                ) {
                  return (
                    <span
                      key={cell.date}
                      className={styles.cellBlank}
                      aria-hidden="true"
                    />
                  );
                }
                const isExam = cell.position === "exam";
                const rawCap = dayCaps[cell.date] ?? "";
                const parsedCap = parseCap(rawCap, "Day cap");
                const hasCap =
                  !isExam &&
                  parsedCap.ok &&
                  parsedCap.value !== null;
                const classes = [
                  styles.cell,
                  isExam
                    ? styles.cellExam
                    : cell.isOff
                      ? styles.cellOff
                      : styles.cellStudy,
                  cell.isStart ? styles.cellStart : "",
                  hasCap ? styles.cellWithCap : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                const status = isExam
                  ? "exam day"
                  : cell.isOff
                    ? "off day"
                    : "study day";
                const title = [
                  formatDay(cell.date),
                  status,
                  hasCap && parsedCap.ok && parsedCap.value !== null
                    ? `day cap ${parsedCap.value}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <button
                    key={cell.date}
                    type="button"
                    ref={(node) => {
                      if (node === null) {
                        cellRefs.current.delete(cell.date);
                      } else {
                        cellRefs.current.set(cell.date, node);
                      }
                    }}
                    className={classes}
                    data-date={cell.date}
                    data-testid="exam-calendar-day"
                    disabled={isExam}
                    tabIndex={
                      !isExam && cell.date === rovingDay ? 0 : -1
                    }
                    aria-label={`${formatDay(cell.date)}, ${status}${
                      hasCap && parsedCap.ok && parsedCap.value !== null
                        ? `, day cap ${parsedCap.value}`
                        : ""
                    }`}
                    aria-pressed={
                      isExam ? undefined : cell.isOff
                    }
                    title={title}
                    onPointerDown={(event) =>
                      onCellPointerDown(event, cell)
                    }
                    onPointerEnter={() => onCellPointerEnter(cell)}
                    onKeyDown={(event) => onCellKeyDown(event, cell)}
                    onFocus={() => setFocusedDay(cell.date)}
                  >
                    {cellSize >= 26 ? (
                      <span
                        className={styles.dayNumber}
                        style={{
                          fontSize: Math.max(
                            9,
                            Math.round(cellSize * 0.34),
                          ),
                        }}
                        aria-hidden="true"
                      >
                        {Number(cell.date.slice(8, 10))}
                      </span>
                    ) : null}
                    {hasCap ? (
                      <span className={styles.capDot} aria-hidden="true" />
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </div>

      <div className={styles.legend}>
        <span>
          <i className={`${styles.swatch} ${styles.swatchStudy}`} />
          Study
        </span>
        <span>
          <i className={`${styles.swatch} ${styles.swatchOff}`} />
          Off
        </span>
        <span>
          <i className={`${styles.swatch} ${styles.swatchStart}`} />
          First day
        </span>
        <span>
          <i className={`${styles.swatch} ${styles.swatchExam}`} />
          Exam
        </span>
      </div>

      {summary !== null ? (
        <p className={styles.summary} data-testid="exam-calendar-summary">
          <strong>{summary.studyDays}</strong> study days ·{" "}
          <strong>{summary.offDays}</strong> off ·{" "}
          {formatShortDay(startDay)} – {formatShortDay(examDay)}
        </p>
      ) : null}

      <div className={styles.inspector} data-testid="exam-calendar-inspector">
        {focusedInWindow && focusedDay !== null ? (
          <>
            <div className={styles.inspectorDay}>
              <strong>{formatDay(focusedDay)}</strong>
              <span>
                {offDays.has(focusedDay) ? "Off day" : "Study day"}
              </span>
            </div>
            <button
              type="button"
              className={styles.presetButton}
              onClick={() => {
                pushHistory();
                setDayOff(focusedDay, !offRef.current.has(focusedDay));
              }}
            >
              {offDays.has(focusedDay) ? "Mark as study" : "Mark as off"}
            </button>
            <label className={styles.capField}>
              <span>Day cap</span>
              <input
                type="number"
                min={0}
                max={MAX_DAILY_ATTEMPTS}
                placeholder="Use default"
                value={focusedCap}
                disabled={offDays.has(focusedDay)}
                onChange={(event) =>
                  onDayCapInput(focusedDay, event.target.value)
                }
              />
            </label>
            <button
              type="button"
              className={styles.presetButton}
              onClick={() => clearCap(focusedDay)}
              disabled={focusedCap === ""}
            >
              Clear cap
            </button>
            {offDays.has(focusedDay) ? (
              <span className={styles.hint}>
                Off days are skipped, so their cap is ignored.
              </span>
            ) : null}
          </>
        ) : (
          <p className={styles.hint}>
            Click a day to inspect its status and attempt cap.
          </p>
        )}
      </div>
    </div>
  );
}

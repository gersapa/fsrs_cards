import styles from "./charts.module.css";

export interface BarSeries {
  label: string;
  color: string;
  values: number[];
}

export function BarChart({
  labels,
  series,
  colors,
  overlay,
  overlayLabel,
  overlayMax,
  overlayTicks,
  height = 150,
  labelEvery = 1,
  maxValue,
  formatValue = (value: number) => `${Math.round(value)}`,
}: {
  labels: string[];
  series: BarSeries[];
  colors?: string[];
  overlay?: number[];
  overlayLabel?: string;
  overlayMax?: number;
  overlayTicks?: string[];
  height?: number;
  labelEvery?: number;
  maxValue?: number;
  formatValue?: (value: number) => string;
}) {
  const peak = Math.max(
    1,
    maxValue ?? 0,
    ...series.flatMap((item) => item.values),
    ...(overlayMax === undefined ? (overlay ?? []) : []),
  );
  const smallTickCount = Math.min(5, Math.max(2, Math.ceil(peak) + 1));
  const fractions =
    peak >= 4
      ? [1, 0.75, 0.5, 0.25, 0]
      : Array.from(
          { length: smallTickCount },
          (_value, index) => 1 - index / (smallTickCount - 1),
        );
  const ticks = fractions.map((fraction) => formatValue(peak * fraction));
  const overlayPeak = Math.max(1, overlayMax ?? peak);
  return (
    <div className={styles.frame}>
      <div className={styles.yAxis} style={{ height }}>
        {ticks.map((tick, index) => (
          <span key={index}>{tick}</span>
        ))}
      </div>
      <div className={styles.body}>
        <div className={styles.barsArea} style={{ height }}>
          <div className={styles.gridLines} aria-hidden="true">
            {ticks.map((_tick, index) => (
              <span key={index} />
            ))}
          </div>
          <div className={styles.columns}>
            {labels.map((label, index) => (
              <div
                key={`${label}-${index}`}
                className={styles.column}
                title={`${label}: ${series
                  .map((item) => `${item.label} ${formatValue(item.values[index] ?? 0)}`)
                  .join(", ")}`}
              >
                <div className={styles.barGroup}>
                  {series.map((item) => {
                    const value = item.values[index] ?? 0;
                    return (
                      <span
                        key={item.label}
                        className={styles.bar}
                        style={{
                          height: `${(value / peak) * 100}%`,
                          background:
                            colors && series.length === 1
                              ? (colors[index] ?? item.color)
                              : item.color,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {overlay && labels.length > 1 ? (
            <svg
              className={styles.overlay}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-label={overlayLabel}
              role="img"
            >
              <polyline
                points={overlay
                  .map((value, index) => {
                    const x =
                      labels.length === 1
                        ? 50
                        : (index / (labels.length - 1)) * 100;
                    const y = 100 - (value / overlayPeak) * 100;
                    return `${x},${y}`;
                  })
                  .join(" ")}
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          ) : null}
        </div>
        <div className={styles.labelsRow}>
          {labels.map((label, index) => (
            <span key={`${label}-label-${index}`}>
              {index % labelEvery === 0 ? label : ""}
            </span>
          ))}
        </div>
      </div>
      {overlay && overlayTicks ? (
        <div className={styles.yAxisRight} style={{ height }}>
          {overlayTicks.map((tick, index) => (
            <span key={index}>{tick}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface PieSlice {
  label: string;
  count: number;
  color: string;
}

export function PieChart({ slices }: { slices: PieSlice[] }) {
  const total = slices.reduce((sum, slice) => sum + slice.count, 0);
  let cursor = 0;
  const stops = slices
    .filter((slice) => slice.count > 0)
    .map((slice) => {
      const start = cursor;
      cursor += (slice.count / total) * 100;
      return `${slice.color} ${start}% ${cursor}%`;
    });
  return (
    <div
      className={styles.pie}
      style={{
        background: total
          ? `conic-gradient(${stops.join(", ")})`
          : "var(--chart-empty)",
      }}
      role="img"
      aria-label={slices
        .map((slice) => `${slice.label} ${slice.count}`)
        .join(", ")}
    />
  );
}

export interface HeatmapDay {
  day: string;
  count: number;
}

function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function CalendarHeatmap({
  year,
  days,
  maxCount,
  large = false,
}: {
  year: number;
  days: HeatmapDay[];
  maxCount: number;
  large?: boolean;
}) {
  const counts = new Map(days.map((entry) => [entry.day, entry.count]));
  const start = new Date(year, 0, 1);
  const end = new Date(year, 11, 31);
  const gridStart = new Date(start);
  gridStart.setDate(start.getDate() - start.getDay());
  const gridEnd = new Date(end);
  gridEnd.setDate(end.getDate() + (6 - end.getDay()));
  const weeks: Date[][] = [];
  const cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    const week: Date[] = [];
    for (let index = 0; index < 7; index += 1) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  const monthLabels = weeks.map((week, index) => {
    const firstOfMonth = week.find((day) => day.getDate() === 1);
    if (firstOfMonth) {
      return { index, label: MONTH_NAMES[firstOfMonth.getMonth()] };
    }
    if (index === 0) {
      return { index, label: MONTH_NAMES[start.getMonth()] };
    }
    return null;
  });
  return (
    <div className={`${styles.calendar} ${large ? styles.calendarLarge : ""}`}>
      <div className={styles.calendarMonths}>
        {monthLabels.map((entry) =>
          entry ? (
            <span
              key={`${entry.index}-${entry.label}`}
              style={{ gridColumnStart: entry.index + 2 }}
            >
              {entry.label}
            </span>
          ) : null,
        )}
      </div>
      <div className={styles.calendarGrid}>
        <div className={styles.calendarWeekdays}>
          {["S", "M", "T", "W", "T", "F", "S"].map((label, index) => (
            <span key={`${label}-${index}`}>{label}</span>
          ))}
        </div>
        {weeks.map((week, weekIndex) => (
          <div className={styles.calendarWeek} key={weekIndex}>
            {week.map((day) => {
              const key = isoDay(day);
              const inYear = day.getFullYear() === year;
              const count = inYear ? (counts.get(key) ?? 0) : 0;
              const level =
                count === 0 || maxCount === 0
                  ? 0
                  : Math.min(4, Math.ceil((count / maxCount) * 4));
              return (
                <span
                  key={key}
                  className={`${styles.heatCell} ${styles[`heat${level}`]} ${
                    inYear ? "" : styles.heatOutside
                  }`}
                  title={inYear ? `${key}: ${count} reviews` : ""}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartLegend({
  items,
  direction = "column",
}: {
  items: Array<{ label: string; color: string; value?: string }>;
  direction?: "column" | "row";
}) {
  return (
    <ul
      className={`${styles.legend} ${
        direction === "row" ? styles.legendRow : ""
      }`}
    >
      {items.map((item) => (
        <li key={item.label}>
          <span className={styles.swatch} style={{ background: item.color }} />
          <span>{item.label}</span>
          {item.value ? <span className={styles.legendValue}>{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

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

export interface LinePoint {
  at: string;
  value: number;
}

export interface LineSeries {
  label: string;
  color: string;
  dashed?: boolean;
  points: LinePoint[];
  attempts?: LinePoint[];
}

/**
 * Two-or-more-series timeline. The x axis is time between the revision start
 * and the exam; the y axis is modeled recall from 0% to 100%. Attempt markers
 * show where the simulator actually scheduled a review.
 */
export function LineChart({
  start,
  end,
  series,
  height = 215,
  startLabel = "Revision start",
  endLabel = "Exam",
}: {
  start: string;
  end: string;
  series: LineSeries[];
  height?: number;
  startLabel?: string;
  endLabel?: string;
}) {
  const width = 600;
  const left = 44;
  const right = width - 12;
  const top = 12;
  const bottom = height - 28;
  const startAt = Date.parse(start);
  const endAt = Date.parse(end);
  const span = Math.max(1, endAt - startAt);
  const x = (at: string) => left + ((Date.parse(at) - startAt) / span) * (right - left);
  const y = (value: number) => bottom - value * (bottom - top);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className={styles.lineFrame}>
      <svg
        className={styles.lineChart}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Projected recall over time. Attempt markers are listed in the table below."
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={left}
              x2={right}
              y1={y(tick)}
              y2={y(tick)}
              className={styles.lineGrid}
            />
            <text x={left - 6} y={y(tick) + 4} textAnchor="end" className={styles.lineAxis}>
              {Math.round(tick * 100)}%
            </text>
          </g>
        ))}
        <text x={left} y={height - 6} className={styles.lineAxis}>
          {startLabel}
        </text>
        <text x={right} y={height - 6} textAnchor="end" className={styles.lineAxis}>
          {endLabel}
        </text>
        {series.map((item) => (
          <g key={item.label}>
            <polyline
              points={item.points.map((point) => `${x(point.at)},${y(point.value)}`).join(" ")}
              fill="none"
              stroke={item.color}
              strokeWidth={2}
              strokeDasharray={item.dashed ? "6 4" : undefined}
              vectorEffect="non-scaling-stroke"
            />
            {(item.attempts ?? []).map((attempt, index) => (
              <circle
                key={index}
                cx={x(attempt.at)}
                cy={y(attempt.value)}
                r={3.5}
                fill={item.color}
                stroke="var(--surface-0)"
                strokeWidth={1}
              >
                <title>
                  {item.label}: {Math.round(attempt.value * 1000) / 10}% at{" "}
                  {attempt.at.slice(0, 16).replace("T", " ")}
                </title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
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

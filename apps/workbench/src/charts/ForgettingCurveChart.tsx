import { useId, useMemo, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type {
  ForgettingCurveOut,
  ForgettingCurvePointOut,
} from "@fsrs-cards/api-client";

import {
  buildCurveGeometry,
  curveAriaLabel,
  curveTargetOffset,
  curveTooltipRows,
  nearestCurvePoint,
} from "../shell/forgettingCurve";
import styles from "./ForgettingCurveChart.module.css";

export interface ForgettingCurveChartProps {
  curve: ForgettingCurveOut;
  retention: number | null;
}

/**
 * The read-only forgetting curve. The backend has already sampled every point
 * through `fsrs_core`; this component only lays them out and reports the point
 * under the pointer. Pointer-only hover is supplementary: the repetition table
 * above remains the accessible data view.
 */
export function ForgettingCurveChart({
  curve,
  retention,
}: ForgettingCurveChartProps) {
  const [active, setActive] = useState<ForgettingCurvePointOut | null>(null);
  const rawId = useId();
  const gradientId = `curve-gradient-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const geometry = useMemo(
    () => buildCurveGeometry(curve, retention),
    [curve, retention],
  );
  const targetOffset = curveTargetOffset(geometry.yMin, retention);
  const label = useMemo(
    () => curveAriaLabel(curve, retention),
    [curve, retention],
  );

  if (curve.points.length === 0) {
    return <p className={styles.empty}>No history in this range.</p>;
  }

  const startMs = curve.domain_start ? Date.parse(curve.domain_start) : NaN;
  const endMs = curve.domain_end ? Date.parse(curve.domain_end) : NaN;
  const canHover =
    Number.isFinite(startMs) &&
    Number.isFinite(endMs) &&
    endMs > startMs &&
    geometry.right > geometry.left;

  const handlePointerMove = (event: ReactPointerEvent<SVGRectElement>) => {
    if (!canHover) {
      return;
    }
    const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (rect === undefined || rect.width === 0) {
      return;
    }
    const svgX = ((event.clientX - rect.left) / rect.width) * geometry.width;
    const ratio = Math.min(
      1,
      Math.max(0, (svgX - geometry.left) / (geometry.right - geometry.left)),
    );
    setActive(nearestCurvePoint(curve.points, startMs + ratio * (endMs - startMs)));
  };

  const activeX =
    active === null ? null : geometry.x(Date.parse(active.at));
  const activeY =
    active === null ? null : geometry.y(active.retrievability * 100);
  const flipHorizontal =
    activeX !== null && activeX > geometry.width * 0.62;
  const flipVertical =
    activeY !== null && activeY < geometry.height * 0.34;

  return (
    <div className={styles.frame}>
      <div className={styles.plot}>
        <svg
        className={styles.chart}
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient
            id={gradientId}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={geometry.bottom}
            x2={0}
            y2={geometry.top}
          >
            <stop offset="0%" style={{ stopColor: "var(--chart-red)" }} />
            <stop
              offset={`${(targetOffset ?? 0.9) * 100}%`}
              style={{ stopColor: "var(--chart-blue)" }}
            />
            <stop offset="100%" style={{ stopColor: "var(--chart-green)" }} />
          </linearGradient>
        </defs>

        {geometry.yTicks.map((tick, index) => (
          <g key={`y-${index}-${tick.label}`}>
            <line
              className={styles.grid}
              x1={geometry.left}
              x2={geometry.right}
              y1={tick.position}
              y2={tick.position}
            />
            <text
              className={styles.axis}
              x={geometry.left - 6}
              y={tick.position + 3}
              textAnchor="end"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {geometry.xTicks.map((tick, index) => (
          <text
            key={`x-${index}-${tick.label}`}
            className={styles.axis}
            x={tick.position}
            y={geometry.height - 10}
            textAnchor={
              index === 0
                ? "start"
                : index === geometry.xTicks.length - 1
                  ? "end"
                  : "middle"
            }
          >
            {tick.label}
          </text>
        ))}

        {geometry.targetY !== null && retention !== null ? (
          <>
            <line
              className={styles.target}
              x1={geometry.left}
              x2={geometry.right}
              y1={geometry.targetY}
              y2={geometry.targetY}
            />
            <text
              className={styles.targetLabel}
              x={geometry.right}
              y={geometry.targetY - 4}
              textAnchor="end"
            >
              Desired {Math.round(retention * 100)}%
            </text>
          </>
        ) : null}

        {geometry.dueX !== null ? (
          <>
            <line
              className={styles.due}
              x1={geometry.dueX}
              x2={geometry.dueX}
              y1={geometry.top}
              y2={geometry.bottom}
            />
            <text
              className={styles.dueLabel}
              x={geometry.dueX + 4}
              y={geometry.top + 9}
            >
              Due
            </text>
          </>
        ) : null}

        {geometry.runs.map((run, index) => {
          const points = run.coords
            .map(([x, y]) => `${x},${y}`)
            .join(" ");
          if (run.coords.length === 1) {
            const [x, y] = run.coords[0]!;
            return (
              <circle
                key={`run-${index}`}
                cx={x}
                cy={y}
                r={2.5}
                style={{ fill: `url(#${gradientId})` }}
              />
            );
          }
          return (
            <polyline
              key={`run-${index}`}
              className={styles.line}
              points={points}
              style={{ stroke: `url(#${gradientId})` }}
              strokeDasharray={run.phase === "future" ? "4 4" : undefined}
            />
          );
        })}

        {geometry.spikes.map((spike, index) =>
          spike.y0 === spike.y1 ? null : (
            <line
              key={`spike-${index}`}
              className={styles.line}
              x1={spike.x}
              x2={spike.x}
              y1={spike.y0}
              y2={spike.y1}
              style={{ stroke: `url(#${gradientId})` }}
            />
          ),
        )}

        {activeX !== null ? (
          <line
            className={styles.focus}
            x1={activeX}
            x2={activeX}
            y1={geometry.top}
            y2={geometry.bottom}
          />
        ) : null}

        <rect
          x={geometry.left}
          y={geometry.top}
          width={geometry.right - geometry.left}
          height={geometry.bottom - geometry.top}
          fill="transparent"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setActive(null)}
        />
      </svg>

      {active !== null && activeX !== null && activeY !== null ? (
        <div
          className={`${styles.tooltip} ${
            flipHorizontal ? styles.tooltipLeft : ""
          } ${flipVertical ? styles.tooltipBelow : ""}`}
          style={{
            left: `${(activeX / geometry.width) * 100}%`,
            top: `${(activeY / geometry.height) * 100}%`,
          }}
          aria-hidden="true"
          data-testid="review-history-curve-tooltip"
        >
          {curveTooltipRows(active).map((row) => (
            <div key={row.label} className={styles.tooltipRow}>
              <span className={styles.tooltipLabel}>{row.label}</span>
              <span className={styles.tooltipValue}>{row.value}</span>
            </div>
          ))}
        </div>
      ) : null}

      </div>

      <div className={styles.caption}>
        <span>Solid past · dashed forecast</span>
        {retention !== null ? (
          <span className={styles.targetCaption}>
            <span className={styles.targetSwatch} aria-hidden="true" />
            Desired retention {Math.round(retention * 100)}%
          </span>
        ) : null}
      </div>
    </div>
  );
}

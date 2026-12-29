import { useId, useMemo, useState } from "react";

export type TimeSliceId = "moving" | "fuel" | "hotel" | "base" | "field" | "support" | "onPlan" | "offPlan" | "workshop" | "silent";

export interface TimeSlice {
  id: TimeSliceId;
  label: string;
  minutes: number;
  color: string;
}

interface TimeAllocationDonutProps {
  slices: TimeSlice[];
  centerLabel?: string;
  activeId?: TimeSliceId | null;
  onSelect?: (id: TimeSliceId) => void;
  compact?: boolean;
}

function polar(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad)
  };
}

/** Setor anelar preenchido (rosca limpa, sem stroke quebrado). */
function donutSlicePath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number
) {
  const sweep = Math.min(Math.max(endAngle - startAngle, 0.001), 359.999);
  const end = startAngle + sweep;
  const largeArc = sweep > 180 ? 1 : 0;
  const outerStart = polar(cx, cy, outerRadius, startAngle);
  const outerEnd = polar(cx, cy, outerRadius, end);
  const innerEnd = polar(cx, cy, innerRadius, end);
  const innerStart = polar(cx, cy, innerRadius, startAngle);

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y}`,
    "Z"
  ].join(" ");
}

function formatHours(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 h";
  const hours = minutes / 60;
  if (hours >= 100) return `${Math.round(hours)} h`;
  if (hours >= 10) return `${hours.toFixed(0)} h`;
  return `${hours.toFixed(1)} h`;
}

const GAP_DEG = 1.6;

export function TimeAllocationDonut({
  slices,
  centerLabel = "Tempo do dia",
  activeId = null,
  onSelect,
  compact = false
}: TimeAllocationDonutProps) {
  const gradientId = useId().replace(/:/g, "");
  const [hovered, setHovered] = useState<TimeSliceId | null>(null);
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.minutes), 0);
  const focusId = hovered ?? activeId;

  const arcs = useMemo(() => {
    if (total <= 0) return [];
    const positive = slices.filter((slice) => slice.minutes > 0);
    const gapBudget = GAP_DEG * positive.length;
    const usable = Math.max(360 - gapBudget, 1);
    let cursor = 0;

    return positive.map((slice) => {
      const span = (slice.minutes / total) * usable;
      const start = cursor + GAP_DEG / 2;
      const end = start + Math.max(span, 0.35);
      cursor += span + GAP_DEG;
      return {
        ...slice,
        start,
        end,
        percent: (slice.minutes / total) * 100
      };
    });
  }, [slices, total]);

  const focus = slices.find((slice) => slice.id === focusId) ?? null;
  const cx = 120;
  const cy = 120;
  const outer = compact ? 79 : 88;
  const inner = compact ? 63 : 58;
  // Compacto: o viewBox encosta na rosca, para o furo ter espaço para o texto.
  const viewBox = compact ? "38 38 164 164" : "0 0 240 240";
  const text = compact ? { value: focus ? 0 : 6, label: focus ? 19 : 25, sub: 35 } : { value: -8, label: 14, sub: 32 };

  return (
    <div
      className={`time-donut${compact ? " is-compact" : ""}`}
      role="img"
      aria-label="Distribuição do tempo operacional"
    >
      <svg viewBox={viewBox} className="time-donut-svg" aria-hidden="true">
        <defs>
          <radialGradient id={`${gradientId}-wash`} cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor="rgba(97,195,208,0.12)" />
            <stop offset="70%" style={{ stopColor: "rgb(var(--asphalt-850-rgb) / 0.2)" }} />
            <stop offset="100%" style={{ stopColor: "rgb(var(--asphalt-950-rgb) / 0)" }} />
          </radialGradient>
        </defs>

        {!compact ? <circle cx={cx} cy={cy} r={108} fill={`url(#${gradientId}-wash)`} /> : null}
        <circle
          cx={cx}
          cy={cy}
          r={(outer + inner) / 2}
          fill="none"
          style={{ stroke: "rgb(var(--asphalt-600-rgb) / 0.45)" }}
          strokeWidth={outer - inner}
        />

        {arcs.map((arc, index) => {
          const emphasized = !focusId || focusId === arc.id;
          const grow = emphasized && focusId ? (compact ? 2 : 3) : 0;
          return (
            <path
              key={arc.id}
              d={donutSlicePath(cx, cy, inner - grow * 0.3, outer + grow, arc.start, arc.end)}
              fill={arc.color}
              opacity={emphasized ? 1 : 0.22}
              className="time-donut-arc"
              style={{ animationDelay: `${index * 70}ms` }}
              onMouseEnter={() => setHovered(arc.id)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelect?.(arc.id)}
            />
          );
        })}

        <circle cx={cx} cy={cy} r={inner - 1} style={{ fill: "var(--asphalt-950)" }} />
        <circle
          cx={cx}
          cy={cy}
          r={inner - 1}
          fill="none"
          style={{ stroke: "rgb(var(--asphalt-600-rgb) / 0.55)" }}
          strokeWidth={1}
        />

        <text x={cx} y={cy + text.value} textAnchor="middle" className="time-donut-center-value">
          {focus ? formatHours(focus.minutes) : formatHours(total)}
        </text>
        <text x={cx} y={cy + text.label} textAnchor="middle" className="time-donut-center-label">
          {focus ? focus.label : centerLabel}
        </text>
        {focus ? (
          <text x={cx} y={cy + text.sub} textAnchor="middle" className="time-donut-center-sub">
            {((focus.minutes / Math.max(total, 1)) * 100).toFixed(0)}% do dia
          </text>
        ) : null}
      </svg>

      <ul className="time-donut-legend">
        {(compact ? slices.filter((slice) => slice.minutes > 0) : slices).map((slice) => {
          const percent = total > 0 ? (slice.minutes / total) * 100 : 0;
          const active = activeId === slice.id;
          return (
            <li key={slice.id}>
              <button
                type="button"
                className={`time-donut-legend-item ${active ? "is-active" : ""}`}
                onMouseEnter={() => setHovered(slice.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelect?.(slice.id)}
              >
                <i style={{ background: slice.color }} />
                <span>
                  <strong>{slice.label}</strong>
                  <small>
                    {formatHours(slice.minutes)} · {percent.toFixed(0)}%
                  </small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

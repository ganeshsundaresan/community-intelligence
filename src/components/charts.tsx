import { cn } from "@/lib/cn";

export type Point = { label: string; value: number };

export function AreaChart({
  data,
  height = 170,
  color = "#1f5c4a",
  id = "area",
  className,
}: {
  data: Point[];
  height?: number;
  color?: string;
  id?: string;
  className?: string;
}) {
  const width = 720;
  const padding = { top: 14, right: 8, bottom: 22, left: 8 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : innerW;
  const points = data.map((d, i) => ({
    x: data.length === 1 ? padding.left + innerW / 2 : padding.left + i * stepX,
    y: padding.top + innerH - (d.value / max) * innerH,
  }));
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const area =
    data.length > 1
      ? `${line} L${(padding.left + innerW).toFixed(1)},${padding.top + innerH} L${padding.left},${padding.top + innerH} Z`
      : "";
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => padding.top + innerH * f);

  return (
    <div className={cn("w-full", className)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Activity over time"
        preserveAspectRatio="none"
      >
        <title>Activity over time</title>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {gridLines.map((y, i) => (
          <line key={i} x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="rgba(28,32,28,0.085)" strokeWidth="1" />
        ))}
        {data.length > 0 ? (
          <>
            <path d={area} fill={`url(#${id}-fill)`} />
            <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {points.length > 0 ? (
              <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="3.5" fill={color} />
            ) : null}
          </>
        ) : null}
        {data.length > 0 ? (
          <>
            <text x={padding.left} y={height - 4} fontSize="10" fill="#8d9288">
              {data[0].label}
            </text>
            <text x={width - padding.right} y={height - 4} fontSize="10" fill="#8d9288" textAnchor="end">
              {data[data.length - 1].label}
            </text>
          </>
        ) : null}
      </svg>
    </div>
  );
}

export function Donut({
  segments,
  total,
  centerLabel,
}: {
  segments: { label: string; value: number; color: string }[];
  total: number;
  centerLabel?: string;
}) {
  const size = 168;
  const stroke = 16;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(1, total);
  const arcs = segments.reduce<
    { label: string; value: number; color: string; length: number; offset: number }[]
  >((acc, segment) => {
    const length = (segment.value / safeTotal) * circumference;
    const previous = acc[acc.length - 1];
    const offset = previous ? previous.offset + previous.length : 0;
    acc.push({ ...segment, length, offset });
    return acc;
  }, []);

  return (
    <div className="flex items-center gap-6">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90" role="img" aria-label="Sentiment distribution">
          <title>Sentiment distribution</title>
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(28,32,28,0.09)" strokeWidth={stroke} />
          {arcs.map((s) => {
            const dash = `${Math.max(0, s.length - 2)} ${circumference - Math.max(0, s.length - 2)}`;
            return (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={s.color}
                strokeWidth={stroke}
                strokeDasharray={dash}
                strokeDashoffset={-s.offset}
                strokeLinecap="butt"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold text-mist-100">{total}</span>
          <span className="text-[10px] uppercase tracking-widest text-mist-600">{centerLabel ?? "total"}</span>
        </div>
      </div>
      <ul className="space-y-2.5 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            <span className="capitalize text-mist-400">{s.label}</span>
            <span className="ml-auto font-medium tabular-nums text-mist-200">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BarList({
  items,
  color = "#1f5c4a",
  emptyLabel = "No data yet",
}: {
  items: { name: string; count: number }[];
  color?: string;
  emptyLabel?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  if (items.length === 0) return <p className="py-6 text-sm text-mist-600">{emptyLabel}</p>;
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.name}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
            <span className="truncate text-mist-300">{item.name}</span>
            <span className="tabular-nums text-mist-500">{item.count}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max(4, (item.count / max) * 100)}%`, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ScoreRing({ score, size = 44 }: { score: number; size?: number }) {
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const color = score >= 65 ? "#1f5c4a" : score >= 40 ? "#a96f22" : "#9a927f";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(28,32,28,0.1)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${circumference * pct} ${circumference}`}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-mist-200">
        {score}
      </span>
    </div>
  );
}

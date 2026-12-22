import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { BarChart3 } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CountUpNumber } from '@/components/ui/craft';
import { cn } from '@/lib/utils';

export const BOTANICAL_PALETTE = [
  '#14532D', // Deep pine
  '#16A34A', // Botanical emerald
  '#84CC16', // Olive lime
  '#0EA5E9', // Sky blue
  '#7C3AED', // Violet
  '#F59E0B', // Sunlit amber
];

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
}

/**
 * Unified Frosted Glass Chart Tooltip (FarmVista + Soilless Editorial style)
 */
export function FrostedChartTooltip({
  active,
  payload,
  label,
  valuePrefix = '',
  valueSuffix = '',
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
  valuePrefix?: string;
  valueSuffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-2xl border border-[#EAEBE6] bg-white/95 px-3.5 py-2.5 text-xs shadow-[0_12px_28px_-8px_rgba(20,30,22,0.18)] backdrop-blur-md">
      {label !== undefined && label !== '' ? (
        <p className="mb-1.5 font-display text-[11px] font-bold text-foreground">{label}</p>
      ) : null}
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const rawVal = entry.value;
          const formatted =
            typeof rawVal === 'number'
              ? `${valuePrefix}${rawVal.toLocaleString()}${valueSuffix}`
              : `${valuePrefix}${rawVal ?? '—'}${valueSuffix}`;
          return (
            <div key={`${entry.name ?? entry.dataKey}-${idx}`} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color || '#16A34A' }}
                />
                {entry.name}
              </span>
              <span className="font-display font-bold text-foreground tabular-nums">{formatted}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * FarmVista 24-Bar Segmented Radial Fan Semi-Circular Gauge
 * Pill-shaped radial bars proportionally colored across real categories,
 * centered bold total, and crisp dot legend below.
 */
export function SegmentedRadialFanGauge({
  segments,
  totalValue,
  totalLabel,
  totalSuffix = '',
  emptyMessage = 'Add records to populate overview',
  className,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  totalValue: number;
  totalLabel: string;
  totalSuffix?: string;
  emptyMessage?: string;
  className?: string;
}) {
  const totalBars = 24;
  const cx = 130;
  const cy = 122;
  const innerR = 66;
  const outerR = 104;
  const sum = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0);

  // Assign each of the 24 radial bars proportionally to categories
  const barColors: string[] = [];
  if (sum > 0) {
    let remaining = totalBars;
    segments.forEach((seg, idx) => {
      if (seg.value <= 0) return;
      const isLastPositive = segments.slice(idx + 1).every((s) => s.value <= 0);
      const count = isLastPositive
        ? remaining
        : Math.max(1, Math.min(remaining, Math.round((seg.value / sum) * totalBars)));
      for (let i = 0; i < count && barColors.length < totalBars; i++) {
        barColors.push(seg.color);
      }
      remaining = Math.max(0, totalBars - barColors.length);
    });
  }

  return (
    <div className={cn('flex flex-col items-center', className)}>
      <div className="relative w-full max-w-[260px]">
        <svg viewBox="0 0 260 138" className="w-full overflow-visible">
          {Array.from({ length: totalBars }, (_, idx) => {
            // Sweep from 180deg (left) to 0deg (right)
            const angleDeg = 180 - (idx / (totalBars - 1)) * 180;
            const rad = (angleDeg * Math.PI) / 180;
            const x1 = cx + innerR * Math.cos(rad);
            const y1 = cy - innerR * Math.sin(rad);
            const x2 = cx + outerR * Math.cos(rad);
            const y2 = cy - outerR * Math.sin(rad);
            const color = sum > 0 ? (barColors[idx] ?? '#E5E7EB') : '#E8EBE6';

            return (
              <motion.line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth="7.5"
                strokeLinecap="round"
                initial={{ opacity: 0, pathLength: 0 }}
                animate={{ opacity: sum > 0 ? 1 : 0.7, pathLength: 1 }}
                transition={{ delay: idx * 0.018, duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-x-0 bottom-1 flex flex-col items-center text-center">
          <span className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {sum > 0 ? (
              <CountUpNumber value={totalValue} suffix={totalSuffix} />
            ) : (
              '0'
            )}
          </span>
          <span className="text-[11px] font-medium text-muted-foreground">
            {sum > 0 ? totalLabel : emptyMessage}
          </span>
        </div>
      </div>

      {segments.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs">
          {segments.map((seg) => {
            const pct = sum > 0 ? Math.round((seg.value / sum) * 100) : 0;
            return (
              <span key={seg.label} className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
                <span className="font-medium text-foreground">{seg.label}:</span>
                <span className="tabular-nums">{sum > 0 ? `${pct}%` : '0'}</span>
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Soilless Farm Lab Dual-Layered Smooth Wave Area Chart (e.g., Cost vs Revenue)
 */
export function DualWaveAreaChart({
  data,
  xKey,
  primaryKey,
  primaryLabel,
  secondaryKey,
  secondaryLabel,
  valuePrefix = '',
  valueSuffix = '',
  height = 230,
  emptyTitle = 'No data recorded yet',
  emptySubtitle = 'Add entries to see trends over time.',
  emptyAction,
}: {
  data: Array<Record<string, string | number>>;
  xKey: string;
  primaryKey: string;
  primaryLabel: string;
  secondaryKey: string;
  secondaryLabel: string;
  valuePrefix?: string;
  valueSuffix?: string;
  height?: number;
  emptyTitle?: string;
  emptySubtitle?: string;
  emptyAction?: ReactNode;
}) {
  if (!data.length) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-[#EAEBE6]/80 bg-[#F4F5F2]/75 px-6 py-8 text-center"
        style={{ minHeight: height }}
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-emerald-700 shadow-2xs ring-1 ring-[#EAEBE6]">
          <BarChart3 className="h-4.5 w-4.5" />
        </div>
        <p className="font-display text-sm font-semibold text-foreground">{emptyTitle}</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">{emptySubtitle}</p>
        {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#14532D]" />
          {primaryLabel}
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#EAB308]" />
          {secondaryLabel}
        </span>
      </div>
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 10, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="dualWavePrimary" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#14532D" stopOpacity={0.55} />
                <stop offset="95%" stopColor="#16A34A" stopOpacity={0.04} />
              </linearGradient>
              <linearGradient id="dualWaveSecondary" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#EAB308" stopOpacity={0.42} />
                <stop offset="95%" stopColor="#FEF08A" stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#EAEBE6" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} width={44} />
            <Tooltip
              cursor={{ stroke: '#16A34A', strokeWidth: 1.5, strokeDasharray: '4 4' }}
              content={<FrostedChartTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />}
            />
            <Area
              type="monotone"
              dataKey={secondaryKey}
              name={secondaryLabel}
              stroke="#CA8A04"
              strokeWidth={2}
              fill="url(#dualWaveSecondary)"
              dot={{ r: 3.5, fill: '#ffffff', stroke: '#CA8A04', strokeWidth: 2 }}
              activeDot={{ r: 5.5, fill: '#EAB308', stroke: '#ffffff', strokeWidth: 2 }}
              animationDuration={650}
            />
            <Area
              type="monotone"
              dataKey={primaryKey}
              name={primaryLabel}
              stroke="#14532D"
              strokeWidth={2.5}
              fill="url(#dualWavePrimary)"
              dot={{ r: 3.5, fill: '#ffffff', stroke: '#14532D', strokeWidth: 2 }}
              activeDot={{ r: 5.5, fill: '#14532D', stroke: '#ffffff', strokeWidth: 2 }}
              animationDuration={650}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * FarmVista Smooth Emerald Spline Area Chart with Hollow Vertex Dots & Vertical Dashed Peak Marker
 */
export function PeakSplineAreaChart({
  data,
  xKey,
  yKey,
  seriesLabel,
  valuePrefix = '',
  valueSuffix = '',
  strokeColor = '#16A34A',
  height = 220,
  emptyTitle = 'No trend data yet',
  emptySubtitle = 'Records will plot automatically as you log them.',
  emptyAction,
}: {
  data: Array<Record<string, string | number>>;
  xKey: string;
  yKey: string;
  seriesLabel: string;
  valuePrefix?: string;
  valueSuffix?: string;
  strokeColor?: string;
  height?: number;
  emptyTitle?: string;
  emptySubtitle?: string;
  emptyAction?: ReactNode;
}) {
  if (!data.length) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-[#EAEBE6]/80 bg-[#F4F5F2]/75 px-6 py-8 text-center"
        style={{ minHeight: height }}
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-emerald-700 shadow-2xs ring-1 ring-[#EAEBE6]">
          <BarChart3 className="h-4.5 w-4.5" />
        </div>
        <p className="font-display text-sm font-semibold text-foreground">{emptyTitle}</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">{emptySubtitle}</p>
        {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
      </div>
    );
  }

  let peakPoint = data[0];
  for (const pt of data) {
    if (Number(pt[yKey] ?? 0) > Number(peakPoint[yKey] ?? 0)) {
      peakPoint = pt;
    }
  }
  const peakX = peakPoint[xKey];
  const peakY = Number(peakPoint[yKey] ?? 0);
  const gradId = `peakSpline_${yKey.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: strokeColor }} />
          {seriesLabel}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#14532D] ring-1 ring-emerald-200">
          Peak ({String(peakX)}): <span className="tabular-nums">{valuePrefix}{peakY.toLocaleString()}{valueSuffix}</span>
        </span>
      </div>
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#EAEBE6" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} width={44} />
            <Tooltip
              cursor={{ stroke: strokeColor, strokeWidth: 1.5, strokeDasharray: '4 4' }}
              content={<FrostedChartTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />}
            />
            {peakX !== undefined ? (
              <ReferenceLine x={peakX} stroke={strokeColor} strokeDasharray="4 4" strokeWidth={1.5} />
            ) : null}
            <Area
              type="monotone"
              dataKey={yKey}
              name={seriesLabel}
              stroke={strokeColor}
              strokeWidth={2.5}
              fill={`url(#${gradId})`}
              dot={{ r: 4, fill: '#ffffff', stroke: strokeColor, strokeWidth: 2 }}
              activeDot={{ r: 6, fill: strokeColor, stroke: '#ffffff', strokeWidth: 2 }}
              animationDuration={650}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * Soilless Farm Lab Thick Botanical Donut Chart with Centered Total & Wrapped Legend
 */
export function BotanicalDonutChart({
  data,
  centerValue,
  centerLabel,
  valuePrefix = '',
  valueSuffix = '',
  height = 210,
  emptyTitle = 'No breakdown yet',
  emptySubtitle = 'Add entries to view category distribution.',
}: {
  data: Array<{ name: string; value: number; color?: string }>;
  centerValue: string;
  centerLabel: string;
  valuePrefix?: string;
  valueSuffix?: string;
  height?: number;
  emptyTitle?: string;
  emptySubtitle?: string;
}) {
  const positive = data.filter((d) => d.value > 0);
  if (!positive.length) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-[#EAEBE6]/80 bg-[#F4F5F2]/75 px-6 py-8 text-center"
        style={{ minHeight: height }}
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-emerald-700 shadow-2xs ring-1 ring-[#EAEBE6]">
          <BarChart3 className="h-4.5 w-4.5" />
        </div>
        <p className="font-display text-sm font-semibold text-foreground">{emptyTitle}</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">{emptySubtitle}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={positive}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius="58%"
              outerRadius="86%"
              paddingAngle={3}
              cornerRadius={8}
              animationDuration={650}
            >
              {positive.map((entry, idx) => (
                <Cell
                  key={entry.name}
                  fill={entry.color || BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length]}
                />
              ))}
            </Pie>
            <Tooltip content={<FrostedChartTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-display text-lg font-bold tracking-tight text-foreground tabular-nums">
            {centerValue}
          </span>
          <span className="text-[11px] text-muted-foreground">{centerLabel}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        {positive.slice(0, 6).map((entry, idx) => (
          <div key={entry.name} className="flex items-center justify-between gap-2 rounded-xl bg-[#F4F5F2] px-2.5 py-1.5">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color || BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length] }}
              />
              <span className="truncate font-medium text-foreground">{entry.name}</span>
            </span>
            <span className="shrink-0 font-semibold text-muted-foreground tabular-nums">
              {valuePrefix}
              {entry.value.toLocaleString()}
              {valueSuffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Soilless Farm Lab Horizontal Slider-Dot Progress Bar
 */
export function SliderProgressBar({
  label,
  valueText,
  percent,
  color = '#16A34A',
  className,
}: {
  label: string;
  valueText: string;
  percent: number;
  color?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between text-xs">
        <span className="truncate font-medium text-foreground">{label}</span>
        <span className="shrink-0 font-semibold text-muted-foreground tabular-nums">{valueText}</span>
      </div>
      <div className="relative h-2.5 w-full rounded-full bg-[#EAEBE6]">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${clamped}%` }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="relative h-full rounded-full"
          style={{ backgroundColor: color }}
        >
          <span
            className="absolute -right-1.5 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 bg-white shadow-xs"
            style={{ borderColor: color }}
          />
        </motion.div>
      </div>
    </div>
  );
}

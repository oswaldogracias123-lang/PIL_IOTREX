/** Chart pieces that do not need the charts library, so pages can show them at once. */
import { motion } from 'motion/react';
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

import { cn } from '@/lib/utils';
import type { AreaState, FeatureClassification } from '@/types/iotrex';

const AREA_STATE_STYLES: Record<AreaState, { label: string; classes: string; dot: string }> = {
  GREEN: {
    label: 'Healthy-looking',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-600',
  },
  YELLOW: {
    label: 'Monitor',
    classes: 'bg-yellow-50 text-yellow-800 border-yellow-200',
    dot: 'bg-yellow-500',
  },
  ORANGE: {
    label: 'Inspect soon',
    classes: 'bg-orange-50 text-orange-800 border-orange-200',
    dot: 'bg-orange-500',
  },
  RED: {
    label: 'Priority inspection',
    classes: 'bg-red-50 text-red-800 border-red-200',
    dot: 'bg-red-600',
  },
  GREY: {
    label: 'Awaiting clear view',
    classes: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    dot: 'bg-zinc-400',
  },
};

export function AreaStateBadge({
  state,
  showCode = false,
  className,
}: {
  state: AreaState;
  showCode?: boolean;
  className?: string;
}) {
  const meta = AREA_STATE_STYLES[state];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        meta.classes,
        className
      )}
    >
      <span className={cn('h-2 w-2 rounded-full', meta.dot)} />
      {showCode ? `${state} · ${meta.label}` : meta.label}
    </span>
  );
}

/**
 * Internal developer classification badges are intentionally suppressed
 * on farmer-facing screens per product presentation rules.
 */
export function ClassificationBadge(_props: {
  classification: FeatureClassification;
  label?: string;
  className?: string;
}) {
  return null;
}

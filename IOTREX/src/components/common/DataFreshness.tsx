import { cn } from '@/lib/utils';
import type { DataFreshnessStatus } from '@/types/iotrex';
import { Clock, Radio, WifiOff, AlertTriangle, HelpCircle, RefreshCw } from 'lucide-react';

interface DataFreshnessProps {
  source: string;
  status: DataFreshnessStatus;
  detail?: string;
  className?: string;
}

const STATUS_META: Record<
  DataFreshnessStatus,
  { label: string; dotClass: string; badgeClass: string; icon: typeof Clock }
> = {
  live: {
    label: 'Live',
    dotClass: 'bg-emerald-500 animate-pulse',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: Radio,
  },
  recently_updated: {
    label: 'Recently updated',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: RefreshCw,
  },
  updated: {
    label: 'Updated',
    dotClass: 'bg-blue-500',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    icon: Clock,
  },
  delayed: {
    label: 'Delayed',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Clock,
  },
  stale: {
    label: 'Outdated',
    dotClass: 'bg-orange-500',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    icon: AlertTriangle,
  },
  unavailable: {
    label: 'Unavailable',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    icon: WifiOff,
  },
  not_connected: {
    label: 'Not connected',
    dotClass: 'bg-zinc-400',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    icon: WifiOff,
  },
  insufficient_data: {
    label: 'Not available yet',
    dotClass: 'bg-zinc-400',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    icon: HelpCircle,
  },
};

export function DataFreshness({ source, status, detail, className }: DataFreshnessProps) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums',
        meta.badgeClass,
        className
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', meta.dotClass)} />
      <span className="font-semibold">{source}:</span>
      <span>{meta.label}</span>
      {detail ? <span className="opacity-75">· {detail}</span> : null}
    </span>
  );
}

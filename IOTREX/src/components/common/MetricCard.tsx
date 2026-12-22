import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CountUpNumber, SpotlightCard } from '@/components/ui/craft';
import { cn } from '@/lib/utils';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: LucideIcon;
  freshness?: ReactNode;
  className?: string;
}

export function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
  freshness,
  className,
}: MetricCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="h-full"
    >
      <SpotlightCard className={cn('h-full justify-between gap-3 py-5', className)}>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-0">
          <CardTitle className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {title}
          </CardTitle>
          {Icon ? (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-800/12 to-emerald-500/10 text-primary ring-1 ring-emerald-800/15">
              <Icon className="h-4 w-4" />
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-1.5">
          <div className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {typeof value === 'number' ? <CountUpNumber value={value} /> : value}
          </div>
          {subtitle ? <p className="text-xs leading-relaxed text-muted-foreground">{subtitle}</p> : null}
          {freshness ? <div className="pt-1">{freshness}</div> : null}
        </CardContent>
      </SpotlightCard>
    </motion.div>
  );
}

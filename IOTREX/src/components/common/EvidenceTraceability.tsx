import { cn } from '@/lib/utils';
import type { EvidenceStep, EvidenceTier } from '@/types/iotrex';
import { CheckCircle2, Cpu, Database, FileSearch, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';

const TIER_META: Record<EvidenceTier, { label: string; icon: typeof Database }> = {
  raw: { label: '1 · Raw Evidence', icon: Database },
  processed: { label: '2 · Processed Evidence', icon: FileSearch },
  prediction: { label: '3 · Model Prediction', icon: Cpu },
  interpretation: { label: '4 · Contextual Interpretation', icon: Sparkles },
  risk: { label: '5 · Risk Assessment', icon: ShieldCheck },
  farmer_confirmed: { label: '6 · Farmer Confirmation', icon: UserCheck },
  expert_confirmed: { label: '7 · Expert Confirmation', icon: CheckCircle2 },
};

export function EvidenceTraceability({
  steps,
  className,
}: {
  steps: EvidenceStep[];
  className?: string;
}) {
  return (
    <div className={cn('space-y-3', className)}>
      {steps.map((step, idx) => {
        const meta = TIER_META[step.tier];
        const Icon = meta.icon;
        return (
          <div key={`${step.tier}-${idx}`} className="relative flex gap-3">
            {idx < steps.length - 1 ? (
              <span className="absolute left-3.5 top-8 h-[calc(100%-0.75rem)] w-px bg-border" />
            ) : null}
            <div className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
              <Icon className="h-3.5 w-3.5" />
            </div>
            <div className="flex-1 rounded-lg border border-border/80 bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-primary">
                  {meta.label}
                </span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {step.timestamp ?? 'Pending observation'}
                </span>
              </div>
              <p className="mt-1 text-sm font-medium text-foreground">{step.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{step.summary}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono">Source: {step.source}</span>
                {step.modelVersion ? (
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                    Model: {step.modelVersion}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

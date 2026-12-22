import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Aceternity-inspired SpotlightCard with smooth mouse-tracking botanical emerald glow
 * and Recent.design editorial hairline border & warm surface elevation.
 */
export function SpotlightCard({
  children,
  className,
  spotlightColor = 'rgba(16, 185, 129, 0.10)',
}: {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
}) {
  const divRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [opacity, setOpacity] = useState(0);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!divRef.current) return;
    const rect = divRef.current.getBoundingClientRect();
    setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  return (
    <div
      ref={divRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setOpacity(1)}
      onMouseLeave={() => setOpacity(0)}
      className={cn(
        'relative flex flex-col gap-5 overflow-hidden rounded-3xl border border-[#EAEBE6] bg-white py-6 text-card-foreground shadow-[0_2px_16px_-6px_rgba(20,30,22,0.06)] transition-all duration-300 hover:-translate-y-0.5 hover:border-emerald-700/25 hover:shadow-[0_14px_32px_-16px_rgba(20,83,45,0.16)]',
        className
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px z-20 transition-opacity duration-300"
        style={{
          opacity,
          background: `radial-gradient(420px circle at ${pos.x}px ${pos.y}px, ${spotlightColor}, transparent 70%)`,
        }}
      />
      {children}
    </div>
  );
}

/**
 * Aceternity-inspired AnimatedTabs using Framer Motion layoutId spring pill.
 */
export function AnimatedTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  layoutId = 'iotrex-animated-tab',
  className,
}: {
  tabs: Array<{ id: T; label: string; icon?: LucideIcon }>;
  activeTab: T;
  onChange: (id: T) => void;
  layoutId?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#EAEBE6] bg-white p-1 shadow-[0_2px_10px_-4px_rgba(20,30,22,0.07)] sm:rounded-full',
        className
      )}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors',
              isActive ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {isActive ? (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full bg-[#14532D] shadow-sm"
              />
            ) : null}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
              {tab.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * ReactBits-inspired smooth animated numeric counter with tabular numerals.
 */
export function CountUpNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  className,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const duration = 650;
    const start = performance.now();
    const from = 0;
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (value - from) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString();

  return (
    <span className={cn('tabular-nums', className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * ReactBits-inspired BlurText headline reveal (subtle blur-to-crisp editorial entrance).
 */
export function BlurText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  return (
    <motion.span
      initial={{ opacity: 0, filter: 'blur(8px)', y: 6 }}
      animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={cn('inline-block', className)}
    >
      {text}
    </motion.span>
  );
}

/**
 * Subtle Recent.design editorial page entrance wrapper.
 */
export function PageReveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}


/** 21st.dev-style Aurora background: drifting blurred emerald/amber blobs. */
export function AuroraBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <div className="animate-aurora absolute -left-24 -top-24 h-80 w-80 rounded-full bg-emerald-400/30 blur-3xl" />
      <div className="animate-aurora-slow absolute -right-20 top-10 h-72 w-72 rounded-full bg-lime-300/20 blur-3xl" />
      <div className="animate-aurora absolute bottom-[-6rem] left-1/3 h-72 w-72 rounded-full bg-amber-300/15 blur-3xl" />
    </div>
  );
}

/** Magic UI / 21st.dev-style ShimmerLink wrapper: light sweep across on hover. */
export function Shimmer({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('group/shimmer relative inline-flex overflow-hidden rounded-xl', className)}>
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[120%] bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-0 group-hover/shimmer:opacity-100 group-hover/shimmer:[animation:shimmer-sweep_0.9s_ease-out]"
      />
    </span>
  );
}

/** Border Beam: a transparent luminous ring that travels around the card edge without covering content. */
export function BorderBeam({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit] p-[1.5px] [-webkit-mask:linear-gradient(#fff_0_0)_content-box,linear-gradient(#fff_0_0)] [-webkit-mask-composite:xor] [mask-composite:exclude]',
        className
      )}
    >
      <div
        className="absolute left-1/2 top-1/2 h-[220%] w-[220%] -translate-x-1/2 -translate-y-1/2 animate-[beam-spin_7s_linear_infinite] opacity-75"
        style={{ background: 'conic-gradient(from 0deg, transparent 0 80%, rgba(52,211,153,0.9) 90%, transparent 100%)' }}
      />
    </div>
  );
}

/** Staggered children entrance. */
export function Stagger({ children, className, delay = 0.06 }: { children: ReactNode[]; className?: string; delay?: number }) {
  return (
    <div className={className}>
      {children.map((child, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * delay, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        >
          {child}
        </motion.div>
      ))}
    </div>
  );
}

/**
 * 21st.dev Glowing Card (ravikatiyar162/glowing-card) adapted to Google Stitch
 * IOTREX Botanical Editorial tokens: orbiting emerald glow dot, diagonal soft light ray,
 * and luminous hairline frame.
 */
export function GlowingMetricCard({
  label,
  value,
  sublabel,
  className,
}: {
  label: string;
  value: ReactNode;
  sublabel?: string;
  className?: string;
}) {
  return (
    <motion.div
      whileHover={{ y: -3, scale: 1.01 }}
      transition={{ type: 'spring', stiffness: 380, damping: 26 }}
      className={cn(
        'group/glow relative overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-white/[0.11] via-white/[0.06] to-emerald-950/30 p-3.5 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]',
        className
      )}
    >
      {/* Orbiting luminous dot from 21st.dev glowing-card */}
      <span
        aria-hidden="true"
        className="animate-orbit-dot pointer-events-none absolute z-20 h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_10px_2px_rgba(110,231,183,0.9)]"
      />
      {/* Diagonal light ray */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-8 -top-8 h-24 w-36 rotate-[-35deg] rounded-full bg-emerald-300/20 blur-2xl transition-opacity duration-500 group-hover/glow:opacity-100 opacity-60"
      />
      {/* Luminous hairline inner edges */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/50 to-transparent" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-3 left-0 w-px bg-gradient-to-b from-transparent via-emerald-300/35 to-transparent" />

      <div className="relative z-10">
        <p className="text-[11px] font-medium tracking-wide text-emerald-200/90">{label}</p>
        <div className="mt-1 text-lg font-bold tracking-tight text-white tabular-nums">{value}</div>
        {sublabel ? <p className="mt-0.5 text-[10px] text-emerald-200/70">{sublabel}</p> : null}
      </div>
    </motion.div>
  );
}

/**
 * Emura / AgroMind Semi-Circular Ticked Arc Gauge (0-100%)
 * Animated SVG arc with subtle radial ticks, glowing circular ring thumb,
 * centered tabular percentage, and optional footer stats.
 */
export function TickedArcGauge({
  value,
  label,
  sublabel,
  accentColor = '#16a34a',
  stats,
  className,
}: {
  value: number | null;
  label: string;
  sublabel?: string;
  accentColor?: string;
  stats?: Array<{ label: string; value: string | number }>;
  className?: string;
}) {
  const clamped = value === null ? 0 : Math.max(0, Math.min(100, value));
  const r = 74;
  const cx = 100;
  const cy = 96;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);
  const angleRad = Math.PI * (1 - clamped / 100);
  const thumbX = cx + r * Math.cos(angleRad);
  const thumbY = cy - r * Math.sin(angleRad);

  const ticks = Array.from({ length: 29 }, (_, idx) => {
    const a = Math.PI * (1 - idx / 28);
    const x1 = cx + (r - 12) * Math.cos(a);
    const y1 = cy - (r - 12) * Math.sin(a);
    const x2 = cx + (r - 6) * Math.cos(a);
    const y2 = cy - (r - 6) * Math.sin(a);
    return { x1, y1, x2, y2, active: idx / 28 <= clamped / 100 };
  });

  return (
    <div className={cn('flex flex-col items-center', className)}>
      <div className="relative w-full max-w-[230px]">
        <svg viewBox="0 0 200 112" className="w-full overflow-visible">
          {ticks.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.active && value !== null ? accentColor : '#d8dcd6'}
              strokeWidth={i % 7 === 0 ? 1.8 : 1.1}
              strokeLinecap="round"
              opacity={t.active && value !== null ? 0.8 : 0.65}
            />
          ))}
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="#e8ebe6"
            strokeWidth="10"
            strokeLinecap="round"
          />
          {value !== null ? (
            <motion.path
              d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
              fill="none"
              stroke={accentColor}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset: dashOffset }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            />
          ) : null}
          {value !== null ? (
            <g>
              <circle cx={thumbX} cy={thumbY} r="7.5" fill="#ffffff" stroke={accentColor} strokeWidth="3.5" />
            </g>
          ) : null}
        </svg>
        <div className="pointer-events-none absolute inset-x-0 bottom-0.5 flex flex-col items-center px-7 text-center">
          <span className="font-display text-3xl font-bold tracking-tight text-foreground tabular-nums">
            {value === null ? '—' : `${Math.round(clamped)}%`}
          </span>
          <span className="text-xs font-medium leading-tight text-muted-foreground">{label}</span>
          {sublabel ? <span className="text-[11px] leading-tight text-muted-foreground/80">{sublabel}</span> : null}
        </div>
      </div>

      {stats && stats.length > 0 ? (
        <div className="mt-5 grid w-full grid-flow-col auto-cols-fr gap-2 border-t border-[#EAEBE6] pt-3.5 text-center">
          {stats.map((s) => (
            <div key={s.label}>
              <p className="font-display text-sm font-bold text-foreground tabular-nums">{s.value}</p>
              <p className="text-[11px] text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Emura Multi-Bar Crimson-to-Emerald Spectrum Meter (36 vertical bars + highlighted marker)
 */
export function SpectrumMeter({
  value,
  label,
  statusText,
  className,
}: {
  value: number;
  label?: string;
  statusText?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const totalBars = 36;
  const activeIdx = Math.round((clamped / 100) * (totalBars - 1));

  const barColor = (idx: number) => {
    const ratio = idx / (totalBars - 1);
    if (ratio < 0.22) return '#dc2626';
    if (ratio < 0.45) return '#f59e0b';
    if (ratio < 0.72) return '#84cc16';
    return '#15803d';
  };

  return (
    <div className={cn('space-y-2', className)}>
      {(label || statusText) ? (
        <div className="flex items-center justify-between gap-2 text-xs">
          {label ? <span className="font-medium text-muted-foreground">{label}</span> : <span />}
          {statusText ? <span className="font-semibold text-foreground">{statusText}</span> : null}
        </div>
      ) : null}
      <div className="flex h-10 items-end gap-[3px]" role="meter" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
        {Array.from({ length: totalBars }, (_, idx) => {
          const isMarker = idx === activeIdx;
          return (
            <motion.span
              key={idx}
              initial={{ scaleY: 0.2, opacity: 0.4 }}
              animate={{ scaleY: 1, opacity: idx <= activeIdx ? 0.95 : 0.32 }}
              transition={{ delay: idx * 0.012, duration: 0.35 }}
              style={{ backgroundColor: barColor(idx), transformOrigin: 'bottom' }}
              className={cn(
                'flex-1 rounded-full transition-all',
                isMarker ? 'h-10 ring-2 ring-emerald-900/20' : 'h-7'
              )}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * My Farm Bento Forest-Green Ruled Nutrient Slider Bar (for Soil N/P/K or Zone Metrics)
 */
export function RuledNutrientBar({
  label,
  valueText,
  percent,
  className,
}: {
  label: string;
  valueText: string;
  percent: number | null;
  className?: string;
}) {
  const clamped = percent === null ? 0 : Math.max(4, Math.min(100, percent));
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="relative h-6 w-full overflow-hidden rounded-lg bg-white/12 p-0.5">
        {percent !== null ? (
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${clamped}%` }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="h-full rounded-md bg-gradient-to-r from-white/30 via-white/75 to-white shadow-xs"
          />
        ) : null}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1 bottom-0.5 flex justify-between opacity-55"
        >
          {Array.from({ length: 24 }, (_, i) => (
            <span key={i} className={cn('w-px bg-white/80', i % 4 === 0 ? 'h-2' : 'h-1')} />
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-emerald-100/95">
        <span className="truncate font-medium">{label}</span>
        <span className="shrink-0 font-semibold tabular-nums">{valueText}</span>
      </div>
    </div>
  );
}

/**
 * Emura Rounded-Full Pill Stat Row (for Weather Temp / Wind / Humidity & clean KPI rows)
 */
export function PillStatRow({
  icon: Icon,
  label,
  value,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2.5 rounded-full bg-[#F4F5F2] px-3.5 py-2 text-xs transition-colors hover:bg-[#EBEEE8]',
        className
      )}
    >
      <span className="inline-flex min-w-0 items-center gap-2 font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="truncate">{label}</span>
      </span>
      <span className="shrink-0 text-right font-display font-bold text-foreground tabular-nums">{value}</span>
    </div>
  );
}

/**
 * Emura Floating Dark-Emerald Frosted Glass Spatial HUD Card
 */
export function FrostedMapHUD({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        'surface-hud-glass rounded-2xl p-3.5 text-white shadow-[0_14px_34px_-10px_rgba(4,24,14,0.6)]',
        className
      )}
    >
      {children}
    </motion.div>
  );
}

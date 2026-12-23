import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, Bot, Check, CheckCircle2, CircleDashed, CloudSun, Coins, Droplets, Loader2, Play, ShieldCheck, Square, Stethoscope,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations } from '@/context/OperationsContext';
import {
  AGENT_IDS, EMPTY_RUN, applyRunEvent, buildFarmSnapshot, streamFarmCheck, withZoneNames, zoneNamesOf,
  type AgentId, type AgentProgress, type FarmRun, type ReportAction, type RiskLevel, type TraceCall, type ZoneNames,
} from '@/lib/farmAgents';
import { loadJson, saveJson } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { fetchFarmWeather } from '@/services/weatherService';
import type { FarmSummary } from '@/types/iotrex';

const RUN_STORAGE_KEY = 'iotrex_last_agent_run_v1';

interface SavedRun {
  farmId: string;
  savedAt: string;
  zones: ZoneNames;
  run: FarmRun;
  approved: number[];
}

const AGENT_ICONS: Record<AgentId, LucideIcon> = { weather: CloudSun, crop_case: Stethoscope, water: Droplets, finance: Coins };
const ACTOR_COLORS: Record<AgentId | 'core', string> = {
  core: 'bg-[#14532D]', weather: 'bg-sky-500', crop_case: 'bg-lime-600', water: 'bg-cyan-600', finance: 'bg-amber-500',
};
const RISK_STYLES: Record<RiskLevel, string> = {
  low: 'bg-emerald-50 text-emerald-800', medium: 'bg-amber-50 text-amber-800', high: 'bg-red-50 text-red-700', unknown: 'bg-muted text-muted-foreground',
};
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const isSavedRun = (value: unknown): value is SavedRun =>
  typeof value === 'object' && value !== null && 'run' in value && 'zones' in value && 'approved' in value;

export function AgentsPage() {
  const { activeFarm } = useFarmContext();
  const { t } = useTranslation();
  if (!activeFarm || activeFarm.sections.length === 0) {
    return (
      <Card>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>{t('agents.needFarm')}</p>
          <Button asChild size="sm"><Link to="/register-farm">{t('common.registerFarm')}</Link></Button>
        </CardContent>
      </Card>
    );
  }
  // A new key starts fresh when the farmer switches farms, which also stops a running check.
  return <FarmCheck key={activeFarm.id} farm={activeFarm} />;
}

function FarmCheck({ farm }: { farm: FarmSummary }) {
  const { t, i18n } = useTranslation();
  const { accessToken } = useAuth();
  const { currency } = useFarmContext();
  const records = useOperations();
  const stopRef = useRef<AbortController | null>(null);
  const [question, setQuestion] = useState('');
  const [running, setRunning] = useState(false);
  const [shown, setShown] = useState<SavedRun | null>(() => {
    const saved = loadJson<SavedRun | null>(RUN_STORAGE_KEY, isSavedRun as (v: unknown) => v is SavedRun | null, null);
    return saved?.farmId === farm.id ? saved : null;
  });
  const [isSaved, setIsSaved] = useState(shown !== null);

  useEffect(() => () => stopRef.current?.abort(), []);

  const start = async () => {
    if (!accessToken) return;
    const stop = new AbortController();
    stopRef.current = stop;
    let current: SavedRun = { farmId: farm.id, savedAt: new Date().toISOString(), zones: zoneNamesOf(farm), run: EMPTY_RUN, approved: [] };
    setRunning(true);
    setIsSaved(false);
    setShown(current);

    const [lng, lat] = farm.centroid;
    const weather = await fetchFarmWeather(farm.id, lat, lng).catch(() => null);
    if (!stop.signal.aborted) {
      await streamFarmCheck(
        { question, language: i18n.language, farm: buildFarmSnapshot(farm, records, weather, currency) },
        accessToken,
        (event) => {
          if (stop.signal.aborted) return;
          current = { ...current, run: applyRunEvent(current.run, event) };
          setShown(current);
        },
        stop.signal
      );
    }
    if (stopRef.current !== stop || stop.signal.aborted) return;
    if (current.run.report) saveJson(RUN_STORAGE_KEY, current);
    setRunning(false);
  };

  const cancel = () => {
    stopRef.current?.abort();
    setRunning(false);
    setShown(null);
  };

  const approve = (index: number, action: ReportAction) => {
    const zone = action.zone ? shown?.zones[action.zone] : undefined;
    if (!shown || !zone || !action.date || shown.approved.includes(index)) return;
    const base = { farmId: farm.id, sectionId: zone.id, sectionName: zone.name, date: action.date, cost: 0 };
    const reason = withZoneNames(action.reason, shown.zones);
    if (action.kind === 'schedule_irrigation' && action.duration_minutes) {
      records.addIrrigation({
        ...base,
        cropName: zone.cropName,
        startTime: '06:30',
        durationMinutes: action.duration_minutes,
        method: 'Drip Irrigation',
        waterLiters: 0,
        status: 'scheduled',
        notes: `AI farm check: ${reason}`,
      });
    } else if (action.kind === 'field_task' && action.task_type) {
      records.addActivity(
        { ...base, type: action.task_type, quantity: '1', unit: 'task', notes: `Planned from AI farm check: ${reason}`, recordedBy: 'AI farm check' },
        currency
      );
    } else {
      return;
    }
    const next = { ...shown, approved: [...shown.approved, index] };
    setShown(next);
    saveJson(RUN_STORAGE_KEY, next);
  };

  const run = shown?.run ?? null;
  const tidy = (text: string) => withZoneNames(text, shown?.zones ?? {});

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> {t('agents.title')}</CardTitle>
          <CardDescription>{t('agents.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!running) void start();
            }}
          >
            <Input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} placeholder={t('agents.questionPlaceholder')} aria-label={t('agents.questionPlaceholder')} disabled={running} />
            {running ? (
              <Button type="button" variant="outline" onClick={cancel}><Square className="h-4 w-4" /> {t('agents.stop')}</Button>
            ) : (
              <Button type="submit" disabled={!accessToken}><Play className="h-4 w-4" /> {t('agents.run')}</Button>
            )}
          </form>
          {!accessToken ? (
            <p className="text-sm text-amber-800">{t('agents.needLogin')} <Link className="font-semibold underline" to="/login">{t('agents.login')}</Link></p>
          ) : null}
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t('agents.privacy')}</p>
          {isSaved && shown ? (
            <Badge variant="secondary">{t('agents.savedRun', { time: new Date(shown.savedAt).toLocaleString() })}</Badge>
          ) : null}
        </CardContent>
      </Card>

      {run ? (
        <>
          {run.error ? (
            <p role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {t(`agents.errors.${run.error.code}`, { defaultValue: run.error.message })}
            </p>
          ) : null}

          <CoreStatus run={run} running={running} tidy={tidy} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {AGENT_IDS.flatMap((id) => {
              const progress = run.agents[id];
              return progress ? [<AgentCard key={id} id={id} progress={progress} tidy={tidy} />] : [];
            })}
          </div>
          {run.report && shown ? <ReportCard run={run} approved={shown.approved} zones={shown.zones} tidy={tidy} onApprove={approve} /> : null}
          {run.calls.length > 0 ? <TraceCard run={run} /> : null}
        </>
      ) : null}
    </div>
  );
}

function CoreStatus({ run, running, tidy }: { run: FarmRun; running: boolean; tidy: (text: string) => string }) {
  const { t } = useTranslation();
  const agents = Object.values(run.agents);
  const stage = run.report
    ? run.report.partial ? 'stagePartial' : 'stageDone'
    : run.error || !running
      ? 'stageStopped'
      : run.goal === null
        ? 'stagePlanning'
        : agents.some((a) => a.status === 'working' || a.status === 'waiting')
          ? 'stageWorking'
          : 'stageReviewing';
  return (
    <Card className="gap-2 bg-[#14532D] py-5 text-white" aria-live="polite">
      <CardContent className="space-y-1.5">
        <p className="flex items-center gap-2 text-sm font-semibold">
          {stage === 'stageDone' ? <CheckCircle2 className="h-4 w-4" /> : running ? <Loader2 className="h-4 w-4 animate-spin" /> : <CircleDashed className="h-4 w-4" />}
          IOTREX Core · {t(`agents.${stage}`)}
        </p>
        {run.goal ? <p className="text-sm text-emerald-50">{tidy(run.goal)}</p> : null}
        {run.followUp ? (
          <p className="text-xs text-emerald-100">{t('agents.followUp', { agent: t(`agents.names.${run.followUp.agent}`) })} {tidy(run.followUp.question)}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function RiskBadge({ level }: { level: RiskLevel }) {
  const { t } = useTranslation();
  return <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', RISK_STYLES[level])}>{t(`agents.risk.${level}`)}</span>;
}

function AgentCard({ id, progress, tidy }: { id: AgentId; progress: AgentProgress; tidy: (text: string) => string }) {
  const { t } = useTranslation();
  const Icon = AGENT_ICONS[id];
  const { finding, status } = progress;
  return (
    <Card className="gap-3 py-5">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-primary" /> {t(`agents.names.${id}`)}
          {status === 'working' ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t('agents.working')} /> : null}
          {status === 'waiting' ? <span className="text-xs font-normal text-muted-foreground">{t('agents.waiting')}</span> : null}
          {status === 'done' && finding ? <RiskBadge level={finding.risk_level} /> : null}
        </CardTitle>
        <CardDescription className="text-xs">{tidy(progress.task)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {status === 'failed' ? <p className="text-red-700">{progress.message}</p> : null}
        {finding ? (
          <>
            <p>{tidy(finding.summary)}</p>
            <p className="font-medium">{tidy(finding.recommendation)}</p>
            {finding.evidence.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                {finding.evidence.map((e, i) => <li key={i}>{tidy(e)}</li>)}
              </ul>
            ) : null}
          </>
        ) : null}
        {progress.tools.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {progress.tools.map((tool) => <code key={tool} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{tool}</code>)}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ReportCard({ run, approved, zones, tidy, onApprove }: {
  run: FarmRun;
  approved: number[];
  zones: ZoneNames;
  tidy: (text: string) => string;
  onApprove: (index: number, action: ReportAction) => void;
}) {
  const { t } = useTranslation();
  const report = run.report!;
  const missing = [...report.failed_agents.map((id) => t('agents.notChecked', { agent: t(`agents.names.${id}`) })), ...report.missing_data.map(tidy)];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">{report.partial ? t('agents.partialTitle') : tidy(report.headline)} <RiskBadge level={report.overall_risk} /></CardTitle>
        <CardDescription>{report.partial ? t('agents.partialNote') : tidy(report.summary)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-3">
          {report.actions.map((action, i) => {
            const done = approved.includes(i);
            return (
              <li key={i} className="flex flex-col gap-3 rounded-2xl border border-[#EAEBE6] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold">{i + 1}. {tidy(action.title)}</p>
                  <p className="text-sm text-muted-foreground">{tidy(action.reason)}</p>
                  {action.kind !== 'advice' ? (
                    <p className="text-xs font-medium text-primary">
                      {[action.zone ? zones[action.zone]?.name : null, action.date, action.duration_minutes ? t('agents.minutes', { count: action.duration_minutes }) : action.task_type]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}
                  {action.safety_note ? <p className="flex items-center gap-1 text-xs text-amber-800"><ShieldCheck className="h-3.5 w-3.5 shrink-0" /> {t(`agents.safety.${action.safety_note}`)}</p> : null}
                </div>
                {action.kind !== 'advice' ? (
                  <Button size="sm" className="shrink-0" variant={done ? 'outline' : 'default'} disabled={done} onClick={() => onApprove(i, action)}>
                    <Check className="h-4 w-4" /> {done ? t('agents.approved') : t('agents.approve')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
        <NoteList title={t('agents.conflicts')} items={report.conflicts_resolved.map(tidy)} />
        <NoteList title={t('agents.missing')} items={missing} />
        <p className="text-xs text-muted-foreground">{t('agents.disclaimer')}</p>
      </CardContent>
    </Card>
  );
}

function NoteList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-semibold">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
    </div>
  );
}

function TraceCard({ run }: { run: FarmRun }) {
  const { t } = useTranslation();
  const { calls, totals } = run;
  const sum = (list: TraceCall[], key: 'input_tokens' | 'output_tokens' | 'thinking_tokens' | 'total_tokens') => list.reduce((acc, c) => acc + c[key], 0);
  const end = Math.max(1, ...calls.map((c) => c.started_ms + c.wait_ms + c.latency_ms));
  const actors = (['core', ...AGENT_IDS] as const).filter((a) => calls.some((c) => c.actor === a));
  const label = (actor: AgentId | 'core') => (actor === 'core' ? 'IOTREX Core' : t(`agents.names.${actor}`));
  const tiles = [
    [t('agents.trace.input'), sum(calls, 'input_tokens').toLocaleString()],
    [t('agents.trace.output'), sum(calls, 'output_tokens').toLocaleString()],
    [t('agents.trace.thinking'), sum(calls, 'thinking_tokens').toLocaleString()],
    [t('agents.trace.total'), sum(calls, 'total_tokens').toLocaleString()],
    [t('agents.trace.latency'), totals ? seconds(totals.latency_ms) : '…'],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('agents.trace.title')}</CardTitle>
        <CardDescription>{t('agents.trace.subtitle', { model: run.model, count: calls.length })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {tiles.map(([name, value]) => (
            <div key={name} className="rounded-2xl bg-[#F4F5F2] p-3">
              <dt className="text-xs text-muted-foreground">{name}</dt>
              <dd className="font-display text-xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="space-y-1.5" role="img" aria-label={t('agents.trace.timeline')}>
          {actors.map((actor) => (
            <div key={actor} className="flex items-center gap-3">
              <span className="w-28 shrink-0 truncate text-xs">{label(actor)}</span>
              <div className="relative h-4 flex-1 rounded bg-[#F4F5F2]">
                {calls.filter((c) => c.actor === actor).map((c) => (
                  <span
                    key={c.no}
                    title={`${c.phase}: ${seconds(c.latency_ms)}`}
                    className={cn('absolute inset-y-0 rounded', c.ok ? ACTOR_COLORS[actor] : 'bg-red-500')}
                    style={{ left: `${((c.started_ms + c.wait_ms) / end) * 100}%`, width: `max(3px, calc(${(c.latency_ms / end) * 100}% - 2px))` }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-right text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 text-left font-medium">{t('agents.trace.agent')}</th>
                <th className="font-medium">{t('agents.trace.calls')}</th>
                <th className="font-medium">{t('agents.trace.input')}</th>
                <th className="font-medium">{t('agents.trace.output')}</th>
                <th className="font-medium">{t('agents.trace.thinking')}</th>
                <th className="font-medium">{t('agents.trace.total')}</th>
                <th className="font-medium">{t('agents.trace.modelTime')}</th>
              </tr>
            </thead>
            <tbody>
              {actors.map((actor) => {
                const own = calls.filter((c) => c.actor === actor);
                return (
                  <tr key={actor} className="border-b last:border-0">
                    <td className="py-2 text-left">{label(actor)}</td>
                    <td>{own.length}</td>
                    <td>{sum(own, 'input_tokens').toLocaleString()}</td>
                    <td>{sum(own, 'output_tokens').toLocaleString()}</td>
                    <td>{sum(own, 'thinking_tokens').toLocaleString()}</td>
                    <td>{sum(own, 'total_tokens').toLocaleString()}</td>
                    <td>{seconds(own.reduce((acc, c) => acc + c.latency_ms, 0))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          {t('agents.trace.note')}
          {calls.some((c) => c.retries > 0) ? ` ${t('agents.trace.retries', { count: calls.reduce((acc, c) => acc + c.retries, 0), time: seconds(calls.reduce((acc, c) => acc + c.wait_ms, 0)) })}` : ''}
        </p>
      </CardContent>
    </Card>
  );
}

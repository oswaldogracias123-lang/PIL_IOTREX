import type { ExpenseRecord, FarmActivityRecord, HarvestRecord, IrrigationRecord, SaleRecord } from '@/context/OperationsContext';
import { API_BASE } from '@/lib/apiClient';
import { localDateString } from '@/lib/date';
import { loadJson } from '@/lib/storage';
import type { FarmWeatherBundle } from '@/services/weatherService';
import type { FarmSummary } from '@/types/iotrex';

export const AGENT_IDS = ['weather', 'crop_case', 'water', 'finance'] as const;
export type AgentId = (typeof AGENT_IDS)[number];
export type RiskLevel = 'low' | 'medium' | 'high' | 'unknown';

export interface AgentFinding {
  summary: string;
  risk_level: RiskLevel;
  evidence: string[];
  recommendation: string;
  missing_data: string[];
}

interface TokenCounts {
  input_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  cached_tokens: number;
  total_tokens: number;
}

export interface TraceCall extends TokenCounts {
  no: number;
  actor: AgentId | 'core';
  phase: string;
  started_ms: number;
  latency_ms: number;
  wait_ms: number;
  retries: number;
  ok: boolean;
}

export interface TraceTotals extends TokenCounts {
  calls: number;
  latency_ms: number;
}

export interface ReportAction {
  title: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  kind: 'schedule_irrigation' | 'field_task' | 'advice';
  zone: string | null;
  date: string | null;
  duration_minutes: number | null;
  task_type: FarmActivityRecord['type'] | null;
  safety_note: 'RAIN_EXPECTED' | 'ALREADY_SCHEDULED' | 'INCOMPLETE' | null;
}

export interface FarmReport {
  headline: string;
  summary: string;
  overall_risk: RiskLevel;
  conflicts_resolved: string[];
  actions: ReportAction[];
  missing_data: string[];
  failed_agents: AgentId[];
  /** True when Core could not finish. Reports saved by older versions do not have it. */
  partial?: boolean;
}

export type RunEvent =
  | { type: 'started'; model: string }
  | { type: 'plan'; plan: { goal: string; steps: Array<{ agent: AgentId; task: string }> } }
  | { type: 'agent_started'; agent: AgentId; task: string }
  | { type: 'agent_done'; agent: AgentId; finding: AgentFinding }
  | { type: 'agent_failed'; agent: AgentId; message: string }
  | { type: 'follow_up'; agent: AgentId; question: string }
  | { type: 'tool'; actor: AgentId | 'core'; tool: string; ok: boolean }
  | { type: 'call'; call: TraceCall }
  | { type: 'report'; report: FarmReport }
  | { type: 'error'; code: string; message: string }
  | { type: 'finished'; totals: TraceTotals };

export interface AgentProgress {
  status: 'waiting' | 'working' | 'done' | 'failed';
  task: string;
  tools: string[];
  finding: AgentFinding | null;
  message: string | null;
}

export interface FarmRun {
  model: string;
  goal: string | null;
  agents: Partial<Record<AgentId, AgentProgress>>;
  followUp: { agent: AgentId; question: string } | null;
  calls: TraceCall[];
  report: FarmReport | null;
  error: { code: string; message: string } | null;
  totals: TraceTotals | null;
}

export const EMPTY_RUN: FarmRun = {
  model: '', goal: null, agents: {}, followUp: null, calls: [], report: null, error: null, totals: null,
};

export function applyRunEvent(run: FarmRun, event: RunEvent): FarmRun {
  const patchAgent = (agent: AgentId, patch: Partial<AgentProgress>): FarmRun => {
    const current = run.agents[agent] ?? { status: 'waiting', task: '', tools: [], finding: null, message: null };
    return { ...run, agents: { ...run.agents, [agent]: { ...current, ...patch } } };
  };
  switch (event.type) {
    case 'started':
      return { ...run, model: event.model };
    case 'plan':
      return {
        ...run,
        goal: event.plan.goal,
        agents: Object.fromEntries(
          event.plan.steps.map((s) => [s.agent, { status: 'waiting', task: s.task, tools: [], finding: null, message: null }])
        ),
      };
    case 'agent_started':
      return patchAgent(event.agent, { status: 'working', task: event.task, message: null });
    case 'agent_done':
      return patchAgent(event.agent, { status: 'done', finding: event.finding });
    case 'agent_failed':
      return patchAgent(event.agent, { status: 'failed', message: event.message });
    case 'follow_up':
      return { ...run, followUp: { agent: event.agent, question: event.question } };
    case 'tool': {
      if (event.actor === 'core') return run;
      const used = run.agents[event.actor]?.tools ?? [];
      return used.includes(event.tool) ? run : patchAgent(event.actor, { tools: [...used, event.tool] });
    }
    case 'call':
      return { ...run, calls: [...run.calls, event.call].sort((a, b) => a.no - b.no) };
    case 'report':
      return { ...run, report: event.report };
    case 'error':
      return { ...run, error: { code: event.code, message: event.message } };
    case 'finished':
      return { ...run, totals: event.totals };
    default:
      return run;
  }
}

/** Latest Crop Doctor photo result, kept so the Crop Case Agent can use it. */
export interface SavedCropScan {
  farmId: string;
  scannedAt: string;
  cropName: string;
  condition: string;
  isHealthy: boolean;
  confidence: number;
  stressedAreaPct: number;
}
export const CROP_SCAN_KEY = 'iotrex_latest_crop_scan_v1';
const SCAN_MAX_AGE_MS = 14 * 86_400_000;

interface StoredSoilReport {
  farmId: string;
  sectionName: string;
  samplingDate: string;
  verificationStatus: string;
  parameters: Array<{ code: string; value: string; unit: string }>;
}
const SOIL_STORAGE_KEY = 'iofarms_soil_reports_v1';

export type ZoneNames = Record<string, { id: string; name: string; cropName: string }>;

const MAX_ZONES = 12;
const isDate = (value: string | null | undefined): value is string => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '');
const clampPercent = (value: number) => Math.min(100, Math.max(0, value));

export function zoneNamesOf(farm: FarmSummary): ZoneNames {
  return Object.fromEntries(
    farm.sections.slice(0, MAX_ZONES).map((s, i) => [`Z${i + 1}`, { id: s.id, name: s.name, cropName: s.cropName }])
  );
}

/** Agents only see Z1, Z2…; this puts the farmer's own zone names back into their text. */
export function withZoneNames(text: string, zones: ZoneNames): string {
  return text.replace(/\bZ\d{1,2}\b/g, (ref) => zones[ref]?.name ?? ref);
}

interface FarmRecords {
  activities: FarmActivityRecord[];
  irrigations: IrrigationRecord[];
  expenses: ExpenseRecord[];
  harvests: HarvestRecord[];
  sales: SaleRecord[];
}

/**
 * The only farm data that leaves the device for the AI. Names, contact and ID details, farm and
 * zone names, notes, buyers, vendors and coordinates are left out on purpose: Google may use
 * free-tier prompts to improve its products.
 */
export function buildFarmSnapshot(farm: FarmSummary, records: FarmRecords, weather: FarmWeatherBundle | null, currency: string) {
  const sections = farm.sections.slice(0, MAX_ZONES);
  const refById = new Map(sections.map((s, i) => [s.id, `Z${i + 1}`]));
  const refByName = new Map(sections.map((s, i) => [s.name, `Z${i + 1}`]));
  const own = <T extends { farmId: string }>(list: T[]) => list.filter((r) => r.farmId === farm.id);
  const cropName = (name: string) => (name === 'Unassigned' ? '' : name.slice(0, 100));

  const soilReports = loadJson(SOIL_STORAGE_KEY, (v: unknown): v is StoredSoilReport[] => Array.isArray(v), []);
  const soil = own(soilReports)
    .filter((r) => isDate(r.samplingDate))
    .sort((a, b) => b.samplingDate.localeCompare(a.samplingDate))[0];
  const scan = loadJson(CROP_SCAN_KEY, (v: unknown): v is SavedCropScan => typeof v === 'object' && v !== null, null as SavedCropScan | null);
  const scanIsUsable = scan && scan.farmId === farm.id && Date.now() - Date.parse(scan.scannedAt) < SCAN_MAX_AGE_MS;
  const hours = weather?.hourly24h ?? [];

  return {
    today: localDateString(),
    region: farm.state.slice(0, 80),
    currency,
    zones: sections.map((s, i) => ({
      ref: `Z${i + 1}`,
      area_acres: s.areaAcres,
      crop_name: cropName(s.cropName),
      growth_stage: s.growthStage.slice(0, 80),
      stage_source: s.stageSource,
      planting_date: isDate(s.plantingDate) ? s.plantingDate : null,
    })),
    weather: weather
      ? {
          retrieved_at: weather.retrievedAt,
          is_stale: weather.isStaleFallback,
          temperature_c: weather.current.temperatureC,
          humidity_pct: clampPercent(weather.current.humidityPct),
          condition: weather.current.condition,
          next_24h: {
            rain_mm: Number(hours.reduce((acc, h) => acc + h.precipMm, 0).toFixed(1)),
            max_rain_probability_pct: clampPercent(Math.max(0, ...hours.map((h) => h.precipProbabilityPct))),
            max_temp_c: Math.max(weather.current.temperatureC, ...hours.map((h) => h.temperatureC)),
            max_wind_kmh: Math.max(weather.current.windSpeedKmh, ...hours.map((h) => h.windKmh)),
            hours_humidity_above_82: hours.filter((h) => h.humidityPct >= 82).length,
          },
          daily: weather.daily7d.slice(0, 7).map((d) => ({
            date: d.date,
            max_temp_c: d.tempMaxC,
            min_temp_c: d.tempMinC,
            rain_mm: d.precipSumMm,
            rain_probability_pct: clampPercent(d.precipProbMaxPct),
          })),
        }
      : null,
    irrigations: own(records.irrigations)
      .filter((i) => isDate(i.date))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 100)
      .map((i) => ({
        zone: refById.get(i.sectionId) ?? null,
        date: i.date,
        duration_minutes: i.durationMinutes,
        water_liters: i.waterLiters,
        cost: i.cost,
        status: i.status,
      })),
    activities: own(records.activities)
      .filter((a) => isDate(a.date))
      .slice(0, 100)
      .map((a) => ({ zone: refById.get(a.sectionId) ?? null, date: a.date, type: a.type, cost: a.cost })),
    // Amounts in another currency cannot be added up, so they are left out.
    expenses: own(records.expenses)
      .filter((e) => isDate(e.date) && e.currency === currency)
      .slice(0, 300)
      .map((e) => ({ date: e.date, category: e.category, amount: e.amount })),
    harvests: own(records.harvests)
      .filter((h) => isDate(h.harvestDate))
      .slice(0, 100)
      .map((h) => ({
        date: h.harvestDate,
        crop_name: cropName(h.cropName),
        quantity_kg: h.quantityKg,
        unsold_kg: Math.max(0, h.quantityKg - records.sales.filter((s) => s.harvestId === h.id).reduce((acc, s) => acc + s.quantitySoldKg, 0)),
      })),
    sales: own(records.sales)
      .filter((s) => isDate(s.saleDate) && s.currency === currency)
      .slice(0, 200)
      .map((s) => ({ date: s.saleDate, crop_name: cropName(s.cropName), quantity_kg: s.quantitySoldKg, revenue: s.revenue })),
    soil: soil
      ? {
          sampled_on: soil.samplingDate,
          zone: refByName.get(soil.sectionName) ?? null,
          farmer_verified: soil.verificationStatus === 'verified',
          values: Object.fromEntries(
            soil.parameters.map((p) => [p.code, p.code === 'pH' ? p.value : `${p.value} ${p.unit}`.slice(0, 30)])
          ),
        }
      : null,
    crop_scan: scanIsUsable
      ? {
          scanned_at: scan.scannedAt,
          crop_name: scan.cropName.slice(0, 100),
          condition: scan.condition.slice(0, 120),
          is_healthy: scan.isHealthy,
          confidence: scan.confidence,
          stressed_area_pct: clampPercent(scan.stressedAreaPct),
        }
      : null,
  };
}

export type FarmSnapshot = ReturnType<typeof buildFarmSnapshot>;

/** Runs a farm check and reports each step as it happens. Problems arrive as an `error` event. */
export async function streamFarmCheck(
  body: { question: string; language: string; farm: FarmSnapshot },
  accessToken: string,
  onEvent: (event: RunEvent) => void,
  signal: AbortSignal
): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/agents/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) {
      const problem = (await res.json()) as { error?: { code: string; message: string } };
      onEvent({ type: 'error', code: problem.error?.code ?? 'SERVER_ERROR', message: problem.error?.message ?? 'The server could not start the farm check.' });
      return;
    }

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let finished = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as RunEvent;
        finished ||= event.type === 'finished';
        onEvent(event);
      }
    }
    if (!finished) onEvent({ type: 'error', code: 'CONNECTION_LOST', message: 'The connection was lost before the farm check finished.' });
  } catch {
    if (signal.aborted) return;
    onEvent({ type: 'error', code: 'SERVER_UNREACHABLE', message: 'The IOTREX server could not be reached.' });
  }
}

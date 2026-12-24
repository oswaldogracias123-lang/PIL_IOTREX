import { evaluateFiveRuleRisk, runCropDoctorReasoning } from '../intelligence/intelligence.routes.js';
import { getMandiPrices, MarketError, median } from '../market/market.js';
import type { FarmSnapshot } from './schemas.js';

/**
 * One reading of the farm data. The farm agents always need the same ones, so the server runs those itself.
 * The voice assistant chooses by the description, because every question needs something else.
 */
export interface FarmTool {
  name: string;
  description: string;
  /** May return a promise. */
  run: (farm: FarmSnapshot) => unknown;
}

/**
 * Writes data with far fewer tokens than JSON: lists of records become a table, so each field name
 * is sent once, and empty values are left out.
 */
export function compact(value: unknown): string {
  const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
  const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const inline = (v: unknown): string => {
    if (isEmpty(v)) return '-';
    if (Array.isArray(v)) return v.map(inline).join('; ');
    if (isRecord(v)) return Object.entries(v).filter(([, x]) => !isEmpty(x)).map(([k, x]) => `${k} ${inline(x)}`).join(', ') || '-';
    return String(v).replace(/[\n|]+/g, ' ');
  };
  if (!isRecord(value)) return inline(value);
  return Object.entries(value)
    .filter(([, v]) => !isEmpty(v))
    .map(([key, v]) => {
      if (!Array.isArray(v) || !v.every(isRecord)) return `${key}: ${inline(v)}`;
      const columns = [...new Set(v.flatMap((row) => Object.keys(row).filter((k) => !isEmpty(row[k]))))];
      return `${key}:\n${[columns.join('|'), ...v.map((row) => columns.map((c) => inline(row[c])).join('|'))].join('\n')}`;
    })
    .join('\n');
}

const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Finished waterings of one zone, newest first. */
function pastWaterings(farm: FarmSnapshot, zone: string) {
  return farm.irrigations
    .filter((i) => i.zone === zone && i.status === 'completed' && i.date <= farm.today)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export const HEAVY_RAIN_MM = 10;
/** Without a known rhythm, a zone counts as due after this many days, the same as in the risk rules. */
const LONG_GAP_DAYS = 10;

export interface WateringDecision {
  zone: string;
  decision: 'water_now' | 'wait_for_rain' | 'not_due' | 'already_scheduled' | 'skip_scheduled' | 'check_by_hand';
  minutes: number | null;
  /** In plain English, for the agents to explain. */
  because: string;
  days_since: number | null;
  scheduled_on: string | null;
  heavy_rain: { date: string; mm: number } | null;
}

/** Says what is wrong when a text leaves out a zone that has to be watered today. */
export function forgottenWatering(text: string, farm: FarmSnapshot): string | null {
  const forgotten = decideWatering(farm).filter((d) => d.decision === 'water_now' && !new RegExp(`(?<![A-Za-z0-9])${d.zone}(?!\\d)`).test(text));
  return forgotten.length > 0
    ? `You left out ${forgotten.map((d) => `${d.zone}, which must be watered today${d.minutes ? ` for ${d.minutes} minutes` : ''}`).join('; ')}. Correct the text; write zones as Z1, Z2.`
    : null;
}

/**
 * Works out the watering for every zone with a crop. The AI only explains it: weighing days, gaps and
 * rain for many zones at once is where a small model forgets a zone or contradicts itself.
 */
export function decideWatering(farm: FarmSnapshot): WateringDecision[] {
  const soon = (farm.weather?.daily ?? []).filter((d) => d.date >= farm.today && daysBetween(farm.today, d.date) <= 2);
  const heavy = soon.find((d) => d.rain_mm >= HEAVY_RAIN_MM);
  const rain = heavy ? `${heavy.rain_mm} mm of rain is forecast for ${heavy.date}` : '';

  return farm.zones.filter((z) => z.crop_name.trim()).map((z) => {
    const past = pastWaterings(farm, z.ref);
    const dates = [...new Set(past.map((i) => i.date))];
    const gap = dates.length > 1 ? Math.round(daysBetween(dates.at(-1)!, dates[0]) / (dates.length - 1)) : null;
    const recent = past.slice(0, 5);
    const usual = recent.length > 0 ? Math.round(sum(recent.map((i) => i.duration_minutes)) / recent.length) : null;
    const booked = farm.irrigations
      .filter((i) => i.zone === z.ref && i.status === 'scheduled' && i.date >= farm.today && daysBetween(farm.today, i.date) <= 3)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const is = (decision: WateringDecision['decision'], because: string, minutes: number | null = null): WateringDecision => ({
      zone: z.ref,
      decision,
      minutes,
      because,
      days_since: past[0] ? daysBetween(past[0].date, farm.today) : null,
      scheduled_on: booked?.date ?? null,
      heavy_rain: heavy ? { date: heavy.date, mm: heavy.rain_mm } : null,
    });

    if (booked) {
      return heavy
        ? is('skip_scheduled', `${booked.duration_minutes} minutes are scheduled for ${booked.date}, but ${rain}`)
        : is('already_scheduled', `${booked.duration_minutes} minutes are scheduled for ${booked.date}`);
    }
    if (!past[0]) return is('check_by_hand', heavy ? `no watering is recorded, and ${rain}` : 'no watering is recorded');

    const days = daysBetween(past[0].date, farm.today);
    const since = `last watered ${days} days ago${gap ? `, usually every ${gap} days` : ''}`;
    if (days < (gap ?? LONG_GAP_DAYS)) return is('not_due', since);
    if (!heavy) return is('water_now', since, usual);
    // Rain today or tomorrow is always worth waiting for.
    const longOverdue = days >= LONG_GAP_DAYS || (gap !== null && days >= gap * 2);
    return longOverdue && daysBetween(farm.today, heavy.date) > 1
      ? is('water_now', `${since}, too long to wait although ${rain}, so about half the usual time`, usual && Math.max(5, Math.round(usual / 2)))
      : is('wait_for_rain', `${since}, but ${rain}`);
  });
}

const MAX_PRICED_CROPS = 4;

/** Crops with unsold harvest come first, because that is what can be sold now. */
function cropsToPrice(farm: FarmSnapshot): string[] {
  const unsold = farm.harvests.filter((h) => h.unsold_kg > 0).map((h) => h.crop_name);
  const names = [...unsold, ...farm.zones.map((z) => z.crop_name)].filter((name) => name.length >= 2);
  return names.filter((name, i) => names.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i).slice(0, MAX_PRICED_CROPS);
}

/** State-wide figures only: naming nearby mandis would tell the AI where the farm is. */
async function mandiSummary(crop: string, state: string, today: string) {
  try {
    const report = await getMandiPrices(crop, state);
    if (!report) return { crop, available: false, note: 'No mandi in the state has reported this crop.' };
    const latest = report.prices.filter((p) => p.date === report.latest_date);
    const perKg = (quintal: number) => Math.round(quintal) / 100;
    return {
      crop,
      date: report.latest_date,
      age_days: Math.max(0, daysBetween(report.latest_date, today)),
      mandis_reporting: new Set(latest.map((p) => p.market)).size,
      usual_price_per_kg: perKg(median(latest.map((p) => p.usual_per_quintal))),
      lowest_price_per_kg: perKg(Math.min(...latest.map((p) => p.min_per_quintal))),
      highest_price_per_kg: perKg(Math.max(...latest.map((p) => p.max_per_quintal))),
    };
  } catch (err) {
    if (!(err instanceof MarketError)) throw err;
    return { crop, available: false, note: 'Mandi prices could not be loaded for this run.' };
  }
}

const tool = (name: string, description: string, run: FarmTool['run']): FarmTool => ({ name, description, run });

export const farmTools = {
  weather: tool('get_weather_forecast', 'Weather now, next 24 hours and 7 days', (farm) => {
    const { weather } = farm;
    if (!weather) return { weather: 'not available for this run' };
    return {
      now: { temp_c: weather.temperature_c, humidity_pct: weather.humidity_pct, sky: weather.condition },
      outdated: weather.is_stale ? `yes, from ${weather.retrieved_at}` : null,
      next_24h: weather.next_24h,
      days: weather.daily.map((d) => ({ date: d.date, max_c: d.max_temp_c, min_c: d.min_temp_c, rain_mm: d.rain_mm, rain_chance_pct: d.rain_probability_pct })),
    };
  }),
  zones: tool('get_zones_and_crops', 'Crop and growth stage of every zone', (farm) => ({
    zones: farm.zones.map((z) => ({ zone: z.ref, crop: z.crop_name, stage: z.growth_stage })),
  })),
  risk: tool('evaluate_crop_risk', 'Risk level of every zone and the reasons', (farm) => ({
    risk_rules: farm.zones.map((zone) => {
      if (zone.crop_name.length < 2) return { zone: zone.ref, crop: 'none recorded' };
      const last = pastWaterings(farm, zone.ref)[0];
      const ph = farm.soil && (farm.soil.zone === null || farm.soil.zone === zone.ref) ? Number(farm.soil.values.pH) : NaN;
      const result = evaluateFiveRuleRisk({
        crop_name: zone.crop_name,
        growth_stage: zone.growth_stage,
        stage_source: zone.stage_source,
        weather: farm.weather
          ? {
              max_temp_c: farm.weather.next_24h.max_temp_c,
              humidity_pct: farm.weather.humidity_pct,
              rainfall_7d_mm: sum(farm.weather.daily.map((d) => d.rain_mm)),
            }
          : undefined,
        soil: ph >= 0 && ph <= 14 ? { ph, farmer_verified: farm.soil?.farmer_verified ?? false } : undefined,
        days_since_irrigation: last ? daysBetween(last.date, farm.today) : undefined,
      });
      return {
        zone: zone.ref,
        crop: zone.crop_name,
        stage: `${zone.growth_stage}${zone.stage_source === 'date_estimated' ? ' (estimated)' : ''}`,
        risk: result.risk_level,
        because: result.rules.filter((rule) => rule.status === 'TRIGGERED').map((rule) => rule.explanation),
      };
    }),
    note: 'Rain in these rules is the 7-day forecast.',
  })),
  scan: tool(
    'get_latest_crop_scan',
    'Latest leaf photo result and how to check it in the field',
    (farm) => {
      const scan = farm.crop_scan;
      if (!scan) return { leaf_photo: 'none' };
      return {
        leaf_photo: { ...scan, scanned_at: scan.scanned_at.slice(0, 10) },
        photo_note:
          scan.confidence < 0.6
            ? 'Low confidence. Ask the farmer for a closer, sharper photo instead of treating.'
            : 'A photo result is not a confirmed diagnosis.',
        how_to_check: scan.is_healthy
          ? null
          : runCropDoctorReasoning({
              crop_name: scan.crop_name.length >= 2 ? scan.crop_name : 'Unknown',
              growth_stage: 'Vegetative',
              symptoms: [scan.condition],
              affected_pattern: 'isolated_plants',
              has_georeferenced_photo: false,
              soil_verified: farm.soil?.farmer_verified ?? false,
              recent_humidity_pct: farm.weather?.humidity_pct,
              recent_max_temp_c: farm.weather?.next_24h.max_temp_c,
            }).possibilities.flatMap((p) => p.physical_inspection_steps),
      };
    }
  ),
  soil: tool('get_soil_report', 'Latest soil lab values', (farm) =>
    farm.soil
      ? { soil_report: { zone: farm.soil.zone ?? 'whole farm', age_days: daysBetween(farm.soil.sampled_on, farm.today), farmer_verified: farm.soil.farmer_verified, ...farm.soil.values } }
      : { soil_report: 'none' }
  ),
  irrigation: tool('get_irrigation_history', 'Watering decision for every zone, worked out from the log and the rain forecast', (farm) => {
    const list = (today: boolean) =>
      decideWatering(farm)
        .filter((d) => (d.decision === 'water_now') === today)
        .map((d) => {
          const crop = farm.zones.find((z) => z.ref === d.zone)!.crop_name;
          const minutes = d.minutes ? ` for ${d.minutes} minutes` : '';
          return `${d.zone} ${crop}${today ? minutes : `, ${d.decision.replaceAll('_', ' ')}`}: ${d.because}`;
        });
    // Two lists instead of a table: a small model overlooked the one zone to water between the others.
    return {
      WATER_TODAY: list(true).join('\n') || 'no zone',
      DO_NOT_WATER_TODAY: list(false).join('\n') || 'no zone',
      rain_by_day: farm.weather ? farm.weather.daily.map((d) => `${d.date} ${d.rain_mm} mm (${d.rain_probability_pct}%)`) : 'unknown',
    };
  }),
  finance: tool(
    'get_finance_summary',
    'Expenses, sales, profit and unsold harvest',
    (farm) => {
      const byCategory: Record<string, number> = {};
      for (const e of farm.expenses) byCategory[e.category] = sum([byCategory[e.category] ?? 0, e.amount]);
      const expenses = sum(farm.expenses.map((e) => e.amount));
      const revenue = sum(farm.sales.map((s) => s.revenue));
      const soldKg = sum(farm.sales.map((s) => s.quantity_kg));
      return {
        currency: farm.currency,
        recorded_expenses: expenses,
        expenses_by_category: byCategory,
        recorded_revenue: revenue,
        [revenue < expenses ? 'loss_so_far' : 'profit_so_far']: Math.abs(sum([revenue, -expenses])),
        average_sale_price_per_kg: soldKg > 0 ? Math.round((revenue / soldKg) * 100) / 100 : null,
        unsold_harvest: farm.harvests.filter((h) => h.unsold_kg > 0),
        money_note: farm.expenses.length + farm.sales.length === 0 ? 'The farmer has not recorded any money yet.' : undefined,
      };
    }
  ),
  mandi: tool(
    'get_mandi_prices',
    'Latest wholesale prices in the state for the crops of this farm',
    async (farm) => {
      const crops = cropsToPrice(farm);
      if (crops.length === 0 || farm.region.trim().length < 2) return { mandi_prices: 'no crop or state is recorded' };
      return {
        mandi_note: `INR, reported in ${farm.region}. Past prices, not a forecast; the farmer's own mandi, quality and charges change what they receive.`,
        mandi_prices: await Promise.all(crops.map((crop) => mandiSummary(crop, farm.region, farm.today))),
      };
    }
  ),
  costs: tool(
    'get_past_action_costs',
    'What waterings and field jobs cost on average',
    (farm) => {
      const average = (costs: number[]) => {
        const paid = costs.filter((c) => c > 0);
        return paid.length ? { average_cost: Math.round(sum(paid) / paid.length), records: paid.length } : null;
      };
      const types = [...new Set(farm.activities.map((a) => a.type))];
      return {
        past_cost_per_watering: average(farm.irrigations.map((i) => i.cost)),
        past_cost_per_job: Object.fromEntries(types.map((t) => [t, average(farm.activities.filter((a) => a.type === t).map((a) => a.cost))])),
      };
    }
  ),
} satisfies Record<string, FarmTool>;

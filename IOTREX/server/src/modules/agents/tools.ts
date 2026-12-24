import { evaluateFiveRuleRisk, runCropDoctorReasoning } from '../intelligence/intelligence.routes.js';
import { getMandiPrices, MarketError, median } from '../market/market.js';
import type { ToolDeclaration } from './model.js';
import type { FarmSnapshot } from './schemas.js';

export interface FarmTool extends ToolDeclaration {
  /** May return a promise. */
  run: (farm: FarmSnapshot, args: Record<string, unknown>) => unknown;
}

const NO_ARGS = { type: 'object', properties: {} };
const ZONE_ARG = {
  type: 'object',
  properties: { zone: { type: 'string', description: 'Zone reference such as Z1' } },
  required: ['zone'],
};

const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function findZone(farm: FarmSnapshot, args: Record<string, unknown>) {
  const zone = farm.zones.find((z) => z.ref === args.zone);
  if (!zone) throw new Error(`Unknown zone. Valid zones: ${farm.zones.map((z) => z.ref).join(', ')}`);
  return zone;
}

function lastWatering(farm: FarmSnapshot, zone: string) {
  return farm.irrigations
    .filter((i) => i.zone === zone && i.status === 'completed' && i.date <= farm.today)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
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

const tool = (
  name: string,
  description: string,
  run: FarmTool['run'],
  parameters: Record<string, unknown> = NO_ARGS
): FarmTool => ({ name, description, run, parameters });

export const farmTools = {
  weather: tool(
    'get_weather_forecast',
    'Current weather, next 24 hours and 7-day forecast for the farm (Open-Meteo).',
    (farm) => farm.weather ?? { available: false, note: 'No weather data was available for this run.' }
  ),
  zones: tool('get_zones_and_crops', 'All farm zones with crop, growth stage, planting date and area.', (farm) => ({
    today: farm.today,
    region: farm.region,
    zones: farm.zones,
  })),
  risk: tool(
    'evaluate_crop_risk',
    'Runs the IOTREX 5-rule risk engine (weather, soil pH, canopy, growth stage, watering) for one zone.',
    (farm, args) => {
      const zone = findZone(farm, args);
      if (zone.crop_name.length < 2) return { available: false, note: `No crop is recorded in ${zone.ref}.` };
      const last = lastWatering(farm, zone.ref);
      const ph = farm.soil && (farm.soil.zone === null || farm.soil.zone === zone.ref) ? Number(farm.soil.values.pH) : NaN;
      return {
        note: 'The rain figure used is the 7-day forecast, not past rainfall. No satellite reading is available.',
        ...evaluateFiveRuleRisk({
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
        }),
      };
    },
    ZONE_ARG
  ),
  scan: tool(
    'get_latest_crop_scan',
    'Result of the latest Crop Doctor leaf photo, with AI confidence, and inspection steps for what it found.',
    (farm) => {
      const scan = farm.crop_scan;
      if (!scan) return { available: false, note: 'No recent leaf photo has been scanned for this farm.' };
      return {
        ...scan,
        note:
          scan.confidence < 0.6
            ? 'Low confidence. Ask the farmer for a closer, sharper photo instead of treating.'
            : 'A photo result is not a confirmed diagnosis.',
        inspection_guidance: scan.is_healthy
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
            }).possibilities,
      };
    }
  ),
  soil: tool(
    'get_soil_report',
    'Latest soil lab values entered by the farmer, and whether the farmer verified them.',
    (farm) =>
      farm.soil
        ? { ...farm.soil, age_days: daysBetween(farm.soil.sampled_on, farm.today) }
        : { available: false, note: 'No soil report is recorded.' }
  ),
  irrigation: tool(
    'get_irrigation_history',
    'Recorded and scheduled watering for each zone, with days since the last completed watering.',
    (farm) => ({
      note: 'From the farmer\'s own log. No soil-moisture sensor is connected.',
      zones: farm.zones.map((z) => {
        const last = lastWatering(farm, z.ref);
        const records = farm.irrigations.filter((i) => i.zone === z.ref);
        return {
          zone: z.ref,
          crop_name: z.crop_name,
          days_since_last_watering: last ? daysBetween(last.date, farm.today) : null,
          recent: records.filter((i) => i.status === 'completed').slice(0, 5),
          upcoming: records.filter((i) => i.status === 'scheduled' && i.date >= farm.today),
          missed: records.filter((i) => i.status === 'missed').length,
        };
      }),
    })
  ),
  finance: tool(
    'get_finance_summary',
    'Total expenses by category, sales revenue, profit so far and unsold harvest.',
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
        profit_so_far: sum([revenue, -expenses]),
        average_sale_price_per_kg: soldKg > 0 ? Math.round((revenue / soldKg) * 100) / 100 : null,
        unsold_harvest: farm.harvests.filter((h) => h.unsold_kg > 0),
        note: farm.expenses.length + farm.sales.length === 0 ? 'The farmer has not recorded any money yet.' : undefined,
      };
    }
  ),
  mandi: tool(
    'get_mandi_prices',
    'Latest reported wholesale (mandi) prices in the farm\'s state for its unsold harvest and current crops, in INR per kg.',
    async (farm) => {
      const crops = cropsToPrice(farm);
      if (crops.length === 0 || farm.region.trim().length < 2) return { available: false, note: 'No crop or state is recorded.' };
      return {
        state: farm.region,
        source: 'AGMARKNET, data.gov.in',
        note: 'Reported past prices, not a forecast. The farmer\'s own mandi, quality and charges change what they receive.',
        prices: await Promise.all(crops.map((crop) => mandiSummary(crop, farm.region, farm.today))),
      };
    }
  ),
  costs: tool(
    'get_past_action_costs',
    'What this farmer paid on average for each kind of field work and per watering. Use it to estimate a cost.',
    (farm) => {
      const average = (costs: number[]) => {
        const paid = costs.filter((c) => c > 0);
        return paid.length ? { average_cost: Math.round(sum(paid) / paid.length), records: paid.length } : null;
      };
      const types = [...new Set(farm.activities.map((a) => a.type))];
      return {
        currency: farm.currency,
        watering: average(farm.irrigations.map((i) => i.cost)),
        field_work: Object.fromEntries(types.map((t) => [t, average(farm.activities.filter((a) => a.type === t).map((a) => a.cost))])),
        note: 'null means there is no past cost, so no estimate can be given.',
      };
    }
  ),
} satisfies Record<string, FarmTool>;

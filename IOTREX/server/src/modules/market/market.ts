import { env } from '../../config/env.js';

/**
 * Daily mandi (wholesale market) prices from AGMARKNET, published by the Government of India on
 * data.gov.in: "Current Daily Price of Various Commodities from Various Markets (Mandi)".
 * Prices are in rupees per quintal (100 kg).
 */
const RESOURCE_URL = 'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070';
const TIMEOUT_MS = 15_000;
const MAX_RECORDS = 500;
const CACHE_MS = 60 * 60_000;
const CACHE_LIMIT = 200;
/** Prices need no login, so this stops one visitor from using up the key's quota. */
const MAX_FETCHES_PER_HOUR = 200;

/** Names farmers and the app use, and what AGMARKNET may call them. Tried in this order. */
const COMMODITY_NAMES: Record<string, string[]> = {
  'bell pepper': ['Capsicum'],
  capsicum: ['Capsicum'],
  brinjal: ['Brinjal'],
  eggplant: ['Brinjal'],
  chilli: ['Green Chilli', 'Chili Red'],
  corn: ['Maize'],
  maize: ['Maize'],
  okra: ['Bhindi(Ladies Finger)'],
  paddy: ['Paddy(Dhan)(Common)', 'Paddy(Common)', 'Rice'],
  rice: ['Rice', 'Paddy(Dhan)(Common)', 'Paddy(Common)'],
  soybean: ['Soyabean'],
  grape: ['Grapes'],
  peanut: ['Groundnut'],
  chickpea: ['Bengal Gram(Gram)(Whole)'],
};
/** District names that differ between everyday spelling and AGMARKNET. */
const DISTRICT_NAMES: Record<string, string> = { nashik: 'nasik', ahmednagar: 'ahilyanagar', aurangabad: 'chhatrapati sambhajinagar' };

export interface MandiPrice {
  market: string;
  district: string;
  variety: string;
  date: string;
  min_per_quintal: number;
  max_per_quintal: number;
  usual_per_quintal: number;
}

export interface MandiReport {
  commodity: string;
  state: string;
  /** Newest reporting date in `prices`. */
  latest_date: string;
  prices: MandiPrice[];
  source: string;
}

export class MarketError extends Error {
  constructor(
    readonly code: 'MARKET_NOT_CONFIGURED' | 'MARKET_KEY_REJECTED' | 'MARKET_BUSY' | 'MARKET_UNAVAILABLE',
    message: string
  ) {
    super(message);
  }
}

const titleCase = (text: string) => text.trim().toLowerCase().replace(/(^|[\s(])\p{L}/gu, (c) => c.toUpperCase());

export function commodityNames(crop: string): string[] {
  const key = crop.trim().toLowerCase().replace(/oes$/, 'o');
  const singular = key.replace(/s$/, '');
  // Unknown crops are tried as written first, then without a plural s ("Onions").
  return COMMODITY_NAMES[key] ?? COMMODITY_NAMES[singular] ?? [...new Set([titleCase(key), titleCase(singular)])];
}

/** Accepts DD/MM/YYYY and YYYY-MM-DD; anything else is not trusted. */
export function toIsoDate(value: unknown): string | null {
  const text = String(value ?? '').trim();
  const indian = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(text);
  const iso = indian ? `${indian[3]}-${indian[2]}-${indian[1]}` : text.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso)) ? iso : null;
}

/** Keeps only complete, sensible rows, and the newest one for each market and variety. */
export function parseRecords(records: unknown): MandiPrice[] {
  if (!Array.isArray(records)) return [];
  const newest = new Map<string, MandiPrice>();
  for (const raw of records as Array<Record<string, unknown>>) {
    const date = toIsoDate(raw?.arrival_date);
    const [min, max, usual] = [raw?.min_price, raw?.max_price, raw?.modal_price].map((v) => Number(String(v ?? '').replace(/,/g, '') || NaN));
    const market = String(raw?.market ?? '').trim();
    if (!date || !market || !(min > 0) || !(max >= min) || !(usual >= min && usual <= max)) continue;
    const row: MandiPrice = {
      market,
      district: String(raw.district ?? '').trim(),
      variety: String(raw.variety ?? '').trim(),
      date,
      min_per_quintal: min,
      max_per_quintal: max,
      usual_per_quintal: usual,
    };
    const key = `${market}|${row.variety}`;
    if (date > (newest.get(key)?.date ?? '')) newest.set(key, row);
  }
  return [...newest.values()].sort((a, b) => b.date.localeCompare(a.date) || a.market.localeCompare(b.market));
}

export function sameDistrict(a: string, b: string): boolean {
  const name = (text: string) => {
    const key = text.trim().toLowerCase();
    return DISTRICT_NAMES[key] ?? key;
  };
  return a.trim() !== '' && name(a) === name(b);
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const cache = new Map<string, { at: number; report: MandiReport | null }>();
let hourStart = 0;
let fetches = 0;

export function resetMarketCache() {
  cache.clear();
  hourStart = 0;
  fetches = 0;
}

async function fetchRecords(state: string, commodity: string): Promise<MandiPrice[]> {
  if (Date.now() - hourStart > 60 * 60_000) {
    hourStart = Date.now();
    fetches = 0;
  }
  if (++fetches > MAX_FETCHES_PER_HOUR) throw new MarketError('MARKET_BUSY', 'Too many price requests. Try again in an hour.');

  const query = new URLSearchParams({
    'api-key': env.DATA_GOV_API_KEY,
    format: 'json',
    limit: String(MAX_RECORDS),
    'filters[state.keyword]': state,
    'filters[commodity]': commodity,
  });
  let res: Response;
  let body: { records?: unknown };
  try {
    res = await fetch(`${RESOURCE_URL}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = (await res.json()) as { records?: unknown };
  } catch (err) {
    // The address holds the key, so only the kind of error is logged.
    console.error('[IOTREX market] data.gov.in request failed:', err instanceof Error ? err.name : 'unknown');
    throw new MarketError('MARKET_UNAVAILABLE', 'The government price service did not answer.');
  }
  if (res.status === 401 || res.status === 403) throw new MarketError('MARKET_KEY_REJECTED', 'data.gov.in rejected the API key set on the server.');
  if (res.status === 429) throw new MarketError('MARKET_BUSY', 'The data.gov.in limit for this key is used up. Try again later.');
  if (!res.ok || !Array.isArray(body?.records)) throw new MarketError('MARKET_UNAVAILABLE', 'The government price service gave no usable answer.');
  return parseRecords(body.records);
}

/** Latest prices for a crop in one state, or null when no mandi there has reported it. */
export async function getMandiPrices(crop: string, state: string): Promise<MandiReport | null> {
  if (!env.DATA_GOV_API_KEY) throw new MarketError('MARKET_NOT_CONFIGURED', 'Set DATA_GOV_API_KEY in server/.env to show mandi prices.');
  const stateName = titleCase(state).replace(/\bAnd\b/g, 'and');
  const names = commodityNames(crop);
  const key = `${stateName}|${names[0]}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.report;

  let report: MandiReport | null = null;
  for (const commodity of names) {
    const prices = await fetchRecords(stateName, commodity);
    if (prices.length === 0) continue;
    report = { commodity, state: stateName, latest_date: prices[0].date, prices, source: 'AGMARKNET via data.gov.in' };
    break;
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), report });
  return report;
}

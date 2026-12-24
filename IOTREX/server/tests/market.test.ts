import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { farmTools } from '../src/modules/agents/tools.js';
import { commodityNames, median, parseRecords, resetMarketCache, sameDistrict, toIsoDate } from '../src/modules/market/market.js';

const key = vi.hoisted(() => ({ value: 'test-key' }));
vi.mock('../src/config/env.js', async (original) => {
  const real = await original<{ env: object }>();
  const env = Object.defineProperty({ ...real.env }, 'DATA_GOV_API_KEY', { get: () => key.value });
  return { ...real, env };
});

const row = (change: object = {}) => ({
  state: 'Maharashtra', district: 'Pune', market: 'Pune', commodity: 'Tomato', variety: 'Local', grade: 'FAQ',
  arrival_date: '23/12/2026', min_price: '1000', max_price: '2000', modal_price: '1500', ...change,
});
const answer = (records: unknown, status = 200) =>
  vi.fn(async (_url: string) => new Response(JSON.stringify({ records }), { status }));
const get = (query: string) => request(createApp()).get(`/api/v1/market/prices?${query}`);
const TOMATO = 'crop=Tomatoes&state=maharashtra&district=Nashik';

beforeEach(() => {
  key.value = 'test-key';
  resetMarketCache();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('reading government records', () => {
  it('accepts both date formats, numbers and text, and drops broken rows', () => {
    const prices = parseRecords([
      row(),
      row({ market: 'Nasik', arrival_date: '2026-12-24', min_price: 1100, max_price: 1900, modal_price: 1600 }),
      row({ market: 'NoPrice', modal_price: 'NA' }),
      row({ market: 'Impossible', modal_price: '9000' }),
      row({ market: 'NoDate', arrival_date: '' }),
      null,
    ]);
    expect(prices.map((p) => [p.market, p.date, p.usual_per_quintal])).toEqual([
      ['Nasik', '2026-12-24', 1600],
      ['Pune', '2026-12-23', 1500],
    ]);
  });

  it('keeps only the newest price of a market', () => {
    const prices = parseRecords([row({ arrival_date: '20/12/2026', modal_price: '1100' }), row()]);
    expect(prices.map((p) => p.usual_per_quintal)).toEqual([1500]);
  });

  it('knows other names for crops and districts', () => {
    expect(commodityNames('Tomatoes')).toEqual(['Tomato']);
    expect(commodityNames(' onions ')).toEqual(['Onions', 'Onion']);
    expect(commodityNames('Bell Pepper')).toEqual(['Capsicum']);
    expect(commodityNames('Grapes')).toEqual(['Grapes']);
    expect(sameDistrict('Nashik', 'Nasik')).toBe(true);
    expect(sameDistrict('', '')).toBe(false);
    expect(toIsoDate('31-02-20')).toBeNull();
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('GET /market/prices', () => {
  it("puts the farm's own district first and asks the government only once", async () => {
    const fetchMock = answer([row(), row({ market: 'Lasalgaon', district: 'Nasik', arrival_date: '22/12/2026' })]);
    vi.stubGlobal('fetch', fetchMock);
    const res = await get(TOMATO);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ commodity: 'Tomato', latest_date: '2026-12-23', district_matches: 1 });
    expect(res.body.data.prices.map((p: { market: string }) => p.market)).toEqual(['Lasalgaon', 'Pune']);
    await get(TOMATO);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.searchParams.get('filters[state.keyword]')).toBe('Maharashtra');
    expect(url.searchParams.get('filters[commodity]')).toBe('Tomato');
  });

  it('says so when no mandi reported the crop', async () => {
    vi.stubGlobal('fetch', answer([]));
    const res = await get(TOMATO);
    expect(res.status).toBe(200);
    expect(res.body.data).toBeNull();
  });

  it('explains a missing key, a rejected key and an outage, without leaking the key', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', answer(undefined, 403));
    expect((await get(TOMATO)).body.error.code).toBe('MARKET_KEY_REJECTED');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('failed https://x?api-key=test-key')));
    const down = await get(TOMATO);
    expect(down.body.error.code).toBe('MARKET_UNAVAILABLE');
    expect(JSON.stringify([down.body, log.mock.calls])).not.toContain('test-key');
    key.value = '';
    expect((await get(TOMATO)).body.error.code).toBe('MARKET_NOT_CONFIGURED');
    expect((await get('crop=1%3D1&state=x')).status).toBe(400);
  });
});

describe('Finance Agent price tool', () => {
  const farm = {
    today: '2026-12-24', region: 'Maharashtra', zones: [{ ref: 'Z1', crop_name: 'Onion' }],
    harvests: [{ date: '2026-12-02', crop_name: 'Tomato', quantity_kg: 100, unsold_kg: 40 }],
  } as unknown as Parameters<typeof farmTools.mandi.run>[0];

  it('gives state prices per kg, unsold crop first, without naming a mandi', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const isTomato = new URL(url).searchParams.get('filters[commodity]') === 'Tomato';
      return new Response(JSON.stringify({ records: isTomato ? [row(), row({ market: 'Lasalgaon', modal_price: '1800' })] : [] }));
    }));
    const result = await farmTools.mandi.run(farm);
    expect(result).toMatchObject({
      mandi_prices: [
        { crop: 'Tomato', date: '2026-12-23', age_days: 1, mandis_reporting: 2, usual_price_per_kg: 16.5, lowest_price_per_kg: 10, highest_price_per_kg: 20 },
        { crop: 'Onion', available: false },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/Lasalgaon|Pune/);
  });

  it('tells the agent when prices are not available', async () => {
    key.value = '';
    expect(await farmTools.mandi.run(farm)).toMatchObject({ mandi_prices: [{ available: false }, { available: false }] });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '@/lib/apiClient';
import { indianSeason, localDatePlusDays, localDateString } from '@/lib/date';
import { enqueueOfflineInspection, flushOfflineInspections, getQueuedInspections } from '@/lib/offlineQueue';
import { fetchFarmWeather } from '@/services/weatherService';

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('dates', () => {
  it('uses the local day early in the morning in India', () => {
    expect(localDateString(new Date('2026-06-30T20:00:00Z'))).toBe('2026-07-01');
    expect(localDatePlusDays(1, new Date(2026, 11, 31))).toBe('2027-01-01');
  });

  it('names the cropping season', () => {
    expect(indianSeason(new Date(2026, 6, 1))).toBe('Kharif 2026');
    expect(indianSeason(new Date(2027, 1, 1))).toBe('Rabi 2026');
  });
});

describe('api client', () => {
  it('reports non-JSON replies and network failures without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html>')).mockRejectedValueOnce(new Error('x')));
    expect((await apiRequest('/a')).error?.code).toBe('SERVER_UNREACHABLE');
    expect((await apiRequest('/a')).success).toBe(false);
  });
});

describe('offline inspections', () => {
  it('keeps failed items and items added while syncing', async () => {
    const item = { farm_id: 'f', inspected_at: '2026-06-01T00:00:00Z', notes: 'n', outcome: 'resolved' as const };
    enqueueOfflineInspection({ ...item, notes: 'fails' });
    enqueueOfflineInspection({ ...item, notes: 'works' });
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      if (calls++ === 0) enqueueOfflineInspection({ ...item, notes: 'late' });
      return json({ success: JSON.parse(String(init.body)).notes === 'works' });
    }));
    expect(await flushOfflineInspections('token')).toEqual({ synced: 1, failed: 1 });
    expect(getQueuedInspections().map((q) => q.notes).sort()).toEqual(['fails', 'late']);
  });
});

describe('weather', () => {
  const hours = Array.from({ length: 48 }, (_, h) => new Date(Date.UTC(2026, 5, 1, h)).toISOString().slice(0, 16));
  const reply = (current: object) => ({
    utc_offset_seconds: -4 * 3600,
    current,
    hourly: { time: hours, temperature_2m: hours.map(() => 20), relative_humidity_2m: hours.map(() => 50) },
    daily: { time: [] },
  });

  it('starts the hourly forecast at the current hour of the farm, not of the browser', async () => {
    vi.useFakeTimers({ now: new Date('2026-06-01T16:30:00Z'), toFake: ['Date'] });
    vi.stubGlobal('fetch', vi.fn(async () => json(reply({ temperature_2m: 20, relative_humidity_2m: 50 }))));
    const bundle = await fetchFarmWeather('f', 40, -74);
    expect(bundle.hourly24h[0].label).toBe('12:00');
  });

  it('fails instead of showing 0 degrees when readings are missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(reply({}))));
    await expect(fetchFarmWeather('f', 40, -74)).rejects.toThrow(/no current conditions/);
  });
});

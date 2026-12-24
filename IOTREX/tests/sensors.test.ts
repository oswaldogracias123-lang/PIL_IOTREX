import { describe, expect, it } from 'vitest';
import { isLive, LIVE_FOR_MS, toZone, type ZoneRow } from '@/lib/sensors';

const row: ZoneRow = {
  created_at: '2026-12-24T08:56:35.742564+00:00',
  zone: 1,
  soil_pct: 0,
  temp_c: 30,
  humidity_pct: 33.4,
  mq135_raw: 2286,
  mq2_raw: 1965,
  dht_ok: true,
};

describe('sensor readings', () => {
  it('keeps a real zero, which is not the same as no value', () => {
    expect(toZone(row)).toMatchObject({ zone: 1, soilPct: 0, tempC: 30, humidityPct: 33.4, airRaw: 2286, gasRaw: 1965 });
  });

  it('drops temperature and humidity when the board could not read that sensor', () => {
    expect(toZone({ ...row, temp_c: 0, humidity_pct: 0, dht_ok: false })).toMatchObject({ tempC: null, humidityPct: null, soilPct: 0 });
  });

  it('calls a reading live only while the board keeps reporting', () => {
    const reading = toZone(row);
    expect(isLive(reading, reading.at + LIVE_FOR_MS)).toBe(true);
    expect(isLive(reading, reading.at + LIVE_FOR_MS + 1)).toBe(false);
    expect(isLive(null, reading.at)).toBe(false);
  });
});

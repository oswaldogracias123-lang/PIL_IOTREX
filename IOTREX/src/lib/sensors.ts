import { getSupabase } from '@/lib/supabaseClient';
import { PUMP_NODE } from '@/lib/pump';

/** The boards report every few seconds. After this long without a report a value is no longer "live". */
export const LIVE_FOR_MS = 30_000;
/** The main board has inputs for two zone boards. */
export const MAX_ZONES = 2;

const HISTORY_SLOTS = 12;
const SLOT_MS = 2 * 60 * 60 * 1000;

/** The raw values are what the sensor pin measures (0 to 4095). They are not calibrated to ppm, NTU or pH. */
export interface MainReading {
  at: number;
  rain: boolean;
  rainRaw: number | null;
  turbidityRaw: number | null;
  tdsRaw: number | null;
  phRaw: number | null;
}

export interface ZoneReading {
  /** Number the zone board gives itself, starting at 1. */
  zone: number;
  at: number;
  soilPct: number | null;
  tempC: number | null;
  humidityPct: number | null;
  airRaw: number | null;
  gasRaw: number | null;
}

export interface SensorSnapshot {
  main: MainReading | null;
  zones: ZoneReading[];
}

interface MainRow {
  created_at: string;
  rain_detected: boolean | null;
  rain_raw: number | null;
  turbidity_raw: number | null;
  tds_raw: number | null;
  ph_raw: number | null;
}

export interface ZoneRow {
  created_at: string;
  zone: number;
  soil_pct: number | null;
  temp_c: number | null;
  humidity_pct: number | null;
  mq135_raw: number | null;
  mq2_raw: number | null;
  dht_ok: boolean | null;
}

const MAIN_COLUMNS = 'created_at, rain_detected, rain_raw, turbidity_raw, tds_raw, ph_raw';
const ZONE_COLUMNS = 'created_at, zone, soil_pct, temp_c, humidity_pct, mq135_raw, mq2_raw, dht_ok';

const toMain = (row: MainRow): MainReading => ({
  at: Date.parse(row.created_at),
  rain: row.rain_detected === true,
  rainRaw: row.rain_raw,
  turbidityRaw: row.turbidity_raw,
  tdsRaw: row.tds_raw,
  phRaw: row.ph_raw,
});

export function toZone(row: ZoneRow): ZoneReading {
  // When the board could not read its temperature sensor, the numbers it sends for it mean nothing.
  const climateOk = row.dht_ok !== false;
  return {
    zone: row.zone,
    at: Date.parse(row.created_at),
    soilPct: row.soil_pct,
    tempC: climateOk ? row.temp_c : null,
    humidityPct: climateOk ? row.humidity_pct : null,
    airRaw: row.mq135_raw,
    gasRaw: row.mq2_raw,
  };
}

export const isLive = (reading: { at: number } | null | undefined, now: number) =>
  Boolean(reading && now - reading.at <= LIVE_FOR_MS);

async function client() {
  const supabase = await getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

/** Newest reading of the main board and of every zone board that has ever reported. */
export async function readSensors(): Promise<SensorSnapshot> {
  const supabase = await client();
  const newestZone = (zone: number) =>
    supabase
      .from('iotrex_zone_node_readings')
      .select(ZONE_COLUMNS)
      .eq('zone', zone)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
  const [main, ...zones] = await Promise.all([
    supabase
      .from('iotrex_main_node_readings')
      .select(MAIN_COLUMNS)
      .eq('node_id', PUMP_NODE)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    ...Array.from({ length: MAX_ZONES }, (_, i) => newestZone(i + 1)),
  ]);
  const failed = [main, ...zones].find((result) => result.error);
  if (failed?.error) throw new Error(failed.error.message);
  return {
    main: main.data ? toMain(main.data as MainRow) : null,
    zones: zones.flatMap((result) => (result.data ? [toZone(result.data as ZoneRow)] : [])),
  };
}

/**
 * The last 24 hours as one reading per two hours. A day holds over 10,000 rows, so each slot asks only for its newest.
 * Slots in which the board was silent are left out.
 */
async function readSlots<Row>(table: string, columns: string, column: string, value: string | number): Promise<Row[]> {
  const supabase = await client();
  const now = Date.now();
  const results = await Promise.all(
    Array.from({ length: HISTORY_SLOTS }, (_, i) => {
      const end = now - (HISTORY_SLOTS - 1 - i) * SLOT_MS;
      return supabase
        .from(table)
        .select(columns)
        .eq(column, value)
        .gt('created_at', new Date(end - SLOT_MS).toISOString())
        .lte('created_at', new Date(end).toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    })
  );
  const failed = results.find((result) => result.error);
  if (failed?.error) throw new Error(failed.error.message);
  return results.flatMap((result) => (result.data ? [result.data as Row] : []));
}

export const readZoneHistory = async (zone: number) =>
  (await readSlots<ZoneRow>('iotrex_zone_node_readings', ZONE_COLUMNS, 'zone', zone)).map(toZone);

export const readMainHistory = async () =>
  (await readSlots<MainRow>('iotrex_main_node_readings', MAIN_COLUMNS, 'node_id', PUMP_NODE)).map(toMain);

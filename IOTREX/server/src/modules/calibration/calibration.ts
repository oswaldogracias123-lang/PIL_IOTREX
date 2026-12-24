/**
 * Turns the raw 12-bit ADC counts sent by the ESP32 main node and the STM32 zone nodes into real
 * values. Points are stored as raw counts of the present boards; numbers from the earlier
 * ESP32-S3 + ADS1115 build do not fit here (other ADC scale, and its soil probe rose when wet).
 */

export const ADC_MAX = 4095;
const ADC_VOLTS = 3.3;

export const MAIN_SENSORS = ['ph', 'tds', 'turbidity'] as const;
export const ZONE_SENSORS = ['soil', 'mq135', 'mq2'] as const;
export const SENSORS = [...MAIN_SENSORS, ...ZONE_SENSORS] as const;
export type Sensor = (typeof SENSORS)[number];

export interface CalibrationPoint {
  zone: number;
  sensor: Sensor;
  reference: number;
  raw: number;
}

/**
 * calibrated      measured with this sensor's own points
 * estimated       standard formula or firmware default, not checked on this sensor
 * not_calibrated  no usable points yet, so no value is given
 * check_sensor    the input sits at the end of its range: unplugged, dry or over-voltage
 * no_data         the board sent no number
 */
export type ReadingStatus = 'calibrated' | 'estimated' | 'not_calibrated' | 'check_sensor' | 'no_data';

export interface SensorReading {
  raw: number | null;
  value: number | null;
  unit: string;
  status: ReadingStatus;
}

const UNITS: Record<Sensor, string> = {
  ph: 'pH',
  tds: 'ppm',
  turbidity: '% clear',
  soil: '%',
  mq135: 'x clean air',
  mq2: 'x clean air',
};

/** SOIL_DRY_RAW and SOIL_WET_RAW in CODES/stm32_sub_node_zone2/main.c. Capacitive: wetter reads lower. */
const SOIL_DEFAULTS = [
  { reference: 0, raw: 3200 },
  { reference: 100, raw: 1450 },
];

/** Two points closer than this (in reference units / raw counts) cannot give a usable line. */
const MIN_GAP: Partial<Record<Sensor, { reference: number; raw: number }>> = {
  ph: { reference: 2, raw: 100 },
  turbidity: { reference: 100, raw: 200 },
  soil: { reference: 100, raw: 300 },
};

type Point = Pick<CalibrationPoint, 'reference' | 'raw'>;

/** What the true value may be when a point is taken. Returns the problem, or null. */
export function referenceProblem(sensor: Sensor, reference: number): string | null {
  switch (sensor) {
    case 'ph':
      return reference >= 1 && reference <= 13 ? null : 'Use the pH printed on the buffer, for example 4, 7 or 9.18.';
    case 'tds':
      return reference >= 50 && reference <= 2000 ? null : 'Use the ppm of the test solution, from 50 to 2000.';
    case 'soil':
      return reference === 0 || reference === 100 ? null : 'Use 0 for the dry probe in air and 100 for the probe in water.';
    case 'turbidity':
      return reference === 0 || reference === 100 ? null : 'Use 0 for muddy water and 100 for clear water.';
    default:
      return reference === 1 ? null : 'Use 1, taken in clean air after the sensor has warmed up.';
  }
}

/** Same curve as the earlier firmware, at 25 °C because no board measures water temperature. */
export function tdsFormula(raw: number): number {
  const v = (raw / ADC_MAX) * ADC_VOLTS;
  return Math.max(0, (133.42 * v ** 3 - 255.86 * v ** 2 + 857.39 * v) * 0.5);
}

/** The newest point and the newest other point far enough from it. `points` is newest first. */
function linePoints(sensor: Sensor, points: Point[]): [Point, Point] | null {
  const gap = MIN_GAP[sensor]!;
  const newest = points[0];
  const other = newest && points.find((p) => Math.abs(p.reference - newest.reference) >= gap.reference);
  if (!newest || !other || Math.abs(other.raw - newest.raw) < gap.raw) return null;
  return [newest, other];
}

function onLine([a, b]: [Point, Point], raw: number): number {
  return a.reference + ((raw - a.raw) * (b.reference - a.reference)) / (b.raw - a.raw);
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/** An input at the end of its range tells nothing. A gas sensor at the top is a strong alarm, not a fault. */
function atLimit(sensor: Sensor, raw: number): boolean {
  return raw <= 20 || (raw >= ADC_MAX - 15 && sensor !== 'mq2' && sensor !== 'mq135');
}

function convert(sensor: Sensor, raw: number, points: Point[]): { value: number; status: ReadingStatus } | null {
  switch (sensor) {
    case 'ph': {
      const line = linePoints(sensor, points);
      return line && { value: clamp(onLine(line, raw), 14), status: 'calibrated' };
    }
    case 'turbidity': {
      const line = linePoints(sensor, points);
      return line && { value: clamp(onLine(line, raw), 100), status: 'calibrated' };
    }
    case 'soil': {
      if (points.length === 0) {
        return { value: clamp(onLine([SOIL_DEFAULTS[0]!, SOIL_DEFAULTS[1]!], raw), 100), status: 'estimated' };
      }
      const line = linePoints(sensor, points);
      // This probe reads lower when wet, so the opposite means the two points were swapped.
      if (!line || line[0].raw > line[1].raw !== line[0].reference < line[1].reference) return null;
      return { value: clamp(onLine(line, raw), 100), status: 'calibrated' };
    }
    case 'tds': {
      const point = points[0];
      if (!point) return { value: tdsFormula(raw), status: 'estimated' };
      const measured = tdsFormula(point.raw);
      return measured > 0 ? { value: (tdsFormula(raw) * point.reference) / measured, status: 'calibrated' } : null;
    }
    default: {
      const cleanAir = points[0]?.raw;
      return cleanAir ? { value: raw / cleanAir, status: 'calibrated' } : null;
    }
  }
}

/** `points` must be newest first, as the API loads them. */
export function readSensor(sensor: Sensor, zone: number, raw: unknown, points: CalibrationPoint[]): SensorReading {
  const unit = UNITS[sensor];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return { raw: null, value: null, unit, status: 'no_data' };
  if (atLimit(sensor, raw)) return { raw, value: null, unit, status: 'check_sensor' };
  const own = points.filter((p) => p.sensor === sensor && p.zone === zone);
  const result = convert(sensor, raw, own);
  if (!result) return { raw, value: null, unit, status: 'not_calibrated' };
  return { raw, value: Math.round(result.value * 100) / 100, unit, status: result.status };
}

export type Payload = Record<string, unknown>;

function zonePayload(payload: Payload, zone: number): Payload | null {
  const value = payload[`zone${zone}`];
  return value && typeof value === 'object' ? (value as Payload) : null;
}

export function rawValue(payload: Payload, sensor: Sensor, zone: number): number | null {
  const source = zone === 0 ? payload : zonePayload(payload, zone);
  const raw = source?.[`${sensor}_raw`];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/** One telemetry row with every sensor converted. Rain and pump are the board's own decisions. */
export function calibrateTelemetry(row: { payload: Payload; created_at: string }, points: CalibrationPoint[]) {
  const { payload } = row;
  const read = (sensor: Sensor, zone: number) => readSensor(sensor, zone, rawValue(payload, sensor, zone), points);
  return {
    measured_at: row.created_at,
    main: {
      ph: read('ph', 0),
      tds: read('tds', 0),
      turbidity: read('turbidity', 0),
      rain_raw: payload.rain_raw ?? null,
      rain_detected: payload.rain_detected ?? null,
      pump_on: payload.pump_on ?? null,
    },
    zones: [1, 2, 3].flatMap((zone) => {
      const data = zonePayload(payload, zone);
      if (!data) return [];
      return [
        {
          zone,
          soil: read('soil', zone),
          mq135: read('mq135', zone),
          mq2: read('mq2', zone),
          // The DHT11 is digital and leaves the factory calibrated.
          temp_c: data.temp_c ?? null,
          humidity_pct: data.humidity_pct ?? null,
        },
      ];
    }),
  };
}

export const MIN_SAMPLES = 5;
const MAX_SPREAD = 60;

/** The middle of the latest raw values, or the reason they cannot be used as a calibration point. */
export function steadyRaw(sensor: Sensor, raws: number[]): { raw: number } | { problem: string } {
  if (raws.length < MIN_SAMPLES) {
    return { problem: `Only ${raws.length} fresh readings. Check that the board is online and wait 30 seconds.` };
  }
  if (raws.some((raw) => atLimit(sensor, raw))) {
    return { problem: 'The sensor reads at the end of its range. Check its wiring and that the probe is in place.' };
  }
  const sorted = [...raws].sort((a, b) => a - b);
  if (sorted[sorted.length - 1]! - sorted[0]! > MAX_SPREAD) {
    return { problem: 'The reading is still moving. Leave the probe still for a minute and try again.' };
  }
  return { raw: sorted[Math.floor(sorted.length / 2)]! };
}

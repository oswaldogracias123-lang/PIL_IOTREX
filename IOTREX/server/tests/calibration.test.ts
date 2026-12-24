import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  calibrateTelemetry,
  readSensor,
  steadyRaw,
  tdsFormula,
  type CalibrationPoint,
  type Sensor,
} from '../src/modules/calibration/calibration.js';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  insertError: null as null | { code: string; message: string },
}));

/** Just enough of the Supabase query builder for these routes; row security is not simulated here. */
vi.mock('../src/lib/supabase.js', () => {
  const from = (table: string) => {
    let rows: Row[] = [...(db.tables[table] ?? [])].sort((a, b) => Number(b.id) - Number(a.id));
    let deleting = false;
    let error: unknown = null;
    const query = {
      select: () => query,
      order: () => query,
      eq: (key: string, value: unknown) => ((rows = rows.filter((r) => r[key] === value)), query),
      limit: (n: number) => ((rows = rows.slice(0, n)), query),
      delete: () => ((deleting = true), query),
      insert: (row: Row) => {
        error = db.insertError;
        const saved = { ...row, id: (db.tables[table]?.length ?? 0) + 1, created_at: new Date().toISOString() };
        if (!error) (db.tables[table] ??= []).push(saved);
        rows = [saved];
        return query;
      },
      single: async () => ({ data: error ? null : rows[0], error }),
      then: (done: (result: unknown) => unknown) => {
        if (deleting) db.tables[table] = db.tables[table]!.filter((r) => !rows.includes(r));
        return Promise.resolve({ data: rows, error }).then(done);
      },
    };
    return query;
  };
  return { createUserSupabaseClient: () => ({ from }), createAnonSupabaseClient: () => null };
});
vi.mock('../src/middleware/auth.js', () => ({
  requireAuth: (req: { user?: unknown }, _res: unknown, next: () => void) => {
    req.user = { id: 'owner', email: '', accessToken: 'token' };
    next();
  },
}));

const { createApp } = await import('../src/app.js');
const app = createApp();
const url = '/api/v1/nodes/main-node-1';

/** Newest first, as the API loads them. */
const points = (sensor: Sensor, zone: number, ...pairs: Array<[number, number]>): CalibrationPoint[] =>
  pairs.map(([reference, raw]) => ({ sensor, zone, reference, raw }));

describe('sensor conversion', () => {
  it('matches the soil percentage the STM32 firmware computes until the probe is calibrated', () => {
    expect(readSensor('soil', 2, 2140, [])).toMatchObject({ value: 60.57, status: 'estimated' });
    expect(readSensor('soil', 2, 3400, []).value).toBe(0);
    expect(readSensor('soil', 2, 1200, []).value).toBe(100);
  });

  it('calibrates soil per zone, wetter meaning a lower count', () => {
    const own = points('soil', 1, [100, 1300], [0, 2900]);
    expect(readSensor('soil', 1, 2100, own)).toMatchObject({ value: 50, status: 'calibrated' });
    expect(readSensor('soil', 2, 2100, own).status).toBe('estimated');
    expect(readSensor('soil', 1, 2100, points('soil', 1, [100, 2900], [0, 1300])).status).toBe('not_calibrated');
  });

  it('gives no pH until two buffers are measured', () => {
    expect(readSensor('ph', 0, 2000, [])).toMatchObject({ value: null, status: 'not_calibrated' });
    expect(readSensor('ph', 0, 2000, points('ph', 0, [7, 2200])).status).toBe('not_calibrated');
    expect(readSensor('ph', 0, 2200, points('ph', 0, [7, 2200], [6.86, 2230])).status).toBe('not_calibrated');
    const own = points('ph', 0, [4, 2870], [7, 2200], [7, 1000]);
    expect(readSensor('ph', 0, 2200, own)).toMatchObject({ value: 7, status: 'calibrated' });
    expect(readSensor('ph', 0, 2535, own).value).toBe(5.5);
  });

  it('keeps the earlier TDS formula and corrects it with one known solution', () => {
    expect(tdsFormula(4095 / 3.3)).toBeCloseTo(367.475, 2); // 1 V, as in the earlier firmware tests
    expect(readSensor('tds', 0, 1000, []).status).toBe('estimated');
    expect(readSensor('tds', 0, 1000, points('tds', 0, [342, 1000]))).toMatchObject({ value: 342, status: 'calibrated' });
  });

  it('reports unplugged inputs, but never hides a gas sensor at full scale', () => {
    expect(readSensor('ph', 0, 0, []).status).toBe('check_sensor');
    expect(readSensor('turbidity', 0, 4095, []).status).toBe('check_sensor');
    expect(readSensor('mq2', 1, 4095, points('mq2', 1, [1, 819]))).toMatchObject({ value: 5, status: 'calibrated' });
    expect(readSensor('mq2', 1, undefined, []).status).toBe('no_data');
  });

  it('skips zones that are offline', () => {
    const result = calibrateTelemetry({ created_at: 'x', payload: { zone1: null, zone2: { soil_raw: 2140 } } }, []);
    expect(result.zones.map((z) => z.zone)).toEqual([2]);
  });

  it('accepts only steady readings as a point', () => {
    expect(steadyRaw('ph', [2200, 2204, 2198, 2201, 2203])).toEqual({ raw: 2201 });
    expect(steadyRaw('ph', [2200, 2204])).toHaveProperty('problem');
    expect(steadyRaw('ph', [2200, 2300, 2198, 2201, 2203])).toHaveProperty('problem');
    expect(steadyRaw('ph', [0, 0, 0, 0, 0])).toHaveProperty('problem');
  });
});

describe('calibration API', () => {
  const send = (payload: Row, ageMs = 0) => {
    const table = (db.tables.iotrex_live_telemetry ??= []);
    for (let i = 0; i < 10; i++) {
      table.push({
        id: table.length + 1,
        node_id: 'main-node-1',
        payload,
        created_at: new Date(Date.now() - ageMs).toISOString(),
      });
    }
  };
  beforeEach(() => {
    db.tables = {};
    db.insertError = null;
  });

  it('calibrates pH from two buffers, converts live readings, and can be reset', async () => {
    send({ ph_raw: 2200 });
    const first = await request(app).post(`${url}/calibration`).send({ sensor: 'ph', reference: 7 });
    expect(first.status).toBe(201);
    expect(first.body.data.reading.status).toBe('not_calibrated');

    send({ ph_raw: 2870 });
    const second = await request(app).post(`${url}/calibration`).send({ sensor: 'ph', reference: 4 });
    expect(second.body.data.reading).toMatchObject({ value: 4, status: 'calibrated' });

    send({ ph_raw: 2535, rain_detected: false });
    const live = await request(app).get(`${url}/readings`);
    expect(live.body.data.online).toBe(true);
    expect(live.body.data.readings).toHaveLength(1);
    expect(live.body.data.readings[0].main.ph.value).toBe(5.5);

    expect((await request(app).get(`${url}/calibration`)).body.data.points).toHaveLength(2);
    expect((await request(app).delete(`${url}/calibration/ph`)).body.data.removed_points).toBe(2);
    expect((await request(app).delete(`${url}/calibration/ph`)).status).toBe(404);
  });

  it('refuses old telemetry, wrong zones and impossible references', async () => {
    send({ ph_raw: 2200 }, 120_000);
    const post = (body: Row) => request(app).post(`${url}/calibration`).send(body);
    expect((await post({ sensor: 'ph', reference: 7 })).status).toBe(409);
    expect((await post({ sensor: 'soil', reference: 0 })).status).toBe(400);
    expect((await post({ sensor: 'ph', zone: 1, reference: 7 })).status).toBe(400);
    expect((await post({ sensor: 'ph', reference: 70 })).status).toBe(400);
    expect((await request(app).get(`${url}/readings?limit=9999`)).status).toBe(400);
  });

  it('answers 403 when the account does not own the board', async () => {
    send({ zone1: { soil_raw: 3000 } });
    db.insertError = { code: '42501', message: 'row-level security' };
    const res = await request(app).post(`${url}/calibration`).send({ sensor: 'soil', zone: 1, reference: 0 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('NOT_OWNER');
  });
});

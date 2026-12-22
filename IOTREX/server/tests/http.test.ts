import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ringPerimeterMeters } from '../src/lib/boundaries.js';
import { activitySchema, harvestSchema, isoDate } from '../src/lib/schemas.js';

const app = createApp();
const square = {
  type: 'Polygon',
  coordinates: [[[73.8, 20], [73.801, 20], [73.801, 20.001], [73.8, 20.001], [73.8, 20]]],
};

describe('HTTP error handling', () => {
  it('answers malformed JSON with 400, not 500', async () => {
    const res = await request(app).post('/api/v1/boundary/detect').set('Content-Type', 'application/json').send('{"a":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.meta.request_id).toMatch(/^req_/);
  });

  it('answers an unknown origin with 403 and allows the web app dev origin', async () => {
    const denied = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(denied.status).toBe(403);
    const allowed = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('answers 503 when the AI worker is unreachable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    const res = await request(app)
      .post('/api/v1/boundary/detect')
      .send({ lat: 20, lng: 73.8 });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AI_WORKER_UNAVAILABLE');
  });
});

describe('Request schemas', () => {
  it('rejects dates that do not exist', () => {
    expect(isoDate.safeParse('2026-02-30').success).toBe(false);
    expect(isoDate.safeParse('2026-02-28').success).toBe(true);
  });

  it('stores activity quantity as text and rejects empty harvests', () => {
    expect(activitySchema.parse({ activity_type: 'Sowing', activity_date: '2026-06-01', quantity: 25 }).quantity).toBe('25');
    const harvest = { crop_name: 'Wheat', harvest_date: '2026-04-01', area_acres: 1 };
    expect(harvestSchema.safeParse({ ...harvest, quantity_kg: 0 }).success).toBe(false);
  });

  it('measures a boundary perimeter in metres', () => {
    expect(ringPerimeterMeters(square)).toBeGreaterThan(420);
    expect(ringPerimeterMeters(square)).toBeLessThan(440);
  });
});

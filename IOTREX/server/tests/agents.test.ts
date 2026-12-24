import { ApiError } from '@google/genai';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { applySafetyRules, runFarmCheck } from '../src/modules/agents/core.js';
import { ModelError, readUsage, retryDelayMs, type AgentModel, type ModelRequest } from '../src/modules/agents/model.js';
import { runRequestSchema, type FarmSnapshot } from '../src/modules/agents/schemas.js';
import { farmTools } from '../src/modules/agents/tools.js';
import type { RunEvent } from '../src/modules/agents/trace.js';

vi.mock('../src/lib/supabase.js', async (original) => ({
  ...(await original<object>()),
  createAnonSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1', email: 'test@example.test' } }, error: null }) },
  }),
}));
vi.mock('../src/config/env.js', async (original) => {
  const real = await original<{ env: object }>();
  // Without a key the mandi tool never goes online during tests.
  return { ...real, env: { ...real.env, DATA_GOV_API_KEY: '' }, isSupabaseConfigured: true };
});

const farm: FarmSnapshot = {
  today: '2026-12-22',
  region: 'Maharashtra',
  currency: 'INR',
  zones: [
    { ref: 'Z1', area_acres: 1, crop_name: 'Tomato', growth_stage: 'Flowering', stage_source: 'farmer_confirmed', planting_date: '2026-10-12' },
    { ref: 'Z2', area_acres: 1, crop_name: '', growth_stage: '', stage_source: 'date_estimated', planting_date: null },
  ],
  weather: {
    retrieved_at: '2026-12-22T06:00:00Z',
    is_stale: false,
    temperature_c: 24,
    humidity_pct: 85,
    condition: 'Rain',
    next_24h: { rain_mm: 2, max_rain_probability_pct: 60, max_temp_c: 30, max_wind_kmh: 10, hours_humidity_above_82: 12 },
    daily: [
      { date: '2026-12-22', max_temp_c: 30, min_temp_c: 18, rain_mm: 2, rain_probability_pct: 60 },
      { date: '2026-12-24', max_temp_c: 28, min_temp_c: 18, rain_mm: 25, rain_probability_pct: 90 },
    ],
  },
  irrigations: [
    { zone: 'Z1', date: '2026-12-10', duration_minutes: 40, water_liters: 1500, cost: 100, status: 'completed' },
    { zone: 'Z1', date: '2026-12-25', duration_minutes: 40, water_liters: 0, cost: 0, status: 'scheduled' },
  ],
  activities: [{ zone: 'Z1', date: '2026-12-01', type: 'Weeding', cost: 600 }],
  expenses: [{ date: '2026-12-01', category: 'Labour', amount: 600 }],
  harvests: [{ date: '2026-12-02', crop_name: 'Tomato', quantity_kg: 100, unsold_kg: 40 }],
  sales: [{ date: '2026-12-03', crop_name: 'Tomato', quantity_kg: 60, revenue: 1500 }],
  soil: null,
  crop_scan: null,
};

const finding = { summary: 'ok', risk_level: 'low', evidence: [], recommendation: 'wait', missing_data: [] };
const report = {
  headline: 'Water Z1', summary: 's', overall_risk: 'medium', conflicts_resolved: [], missing_data: [],
  actions: [{ title: 'Water Z1', reason: 'dry', priority: 'high', kind: 'schedule_irrigation', zone: 'Z1', date: '2026-12-23', duration_minutes: 30 }],
};
const ALL_STEPS = ['weather', 'crop_case', 'water', 'finance'].map((agent) => ({ agent, task: `check ${agent}` }));

type Call = { name: string; args: Record<string, unknown> };
const nameOf = (r: ModelRequest) => /You are (?:the )?(IOTREX Core|\w+(?: Case)? Agent)/.exec(r.system)![1];
const lastTool = (r: ModelRequest) => r.tools.at(-1)!.name;

/** Behaves like a well-behaved Gemini unless `answer` returns something else for a request. */
function fakeModel(answer: (r: ModelRequest) => Call[] | undefined = () => undefined, log: ModelRequest[] = []): AgentModel {
  const usage = { input_tokens: 100, output_tokens: 20, thinking_tokens: 5, cached_tokens: 0, total_tokens: 125 };
  const standard = (r: ModelRequest): Call[] => {
    if (lastTool(r) === 'submit_plan') return [{ name: 'submit_plan', args: { goal: 'g', steps: ALL_STEPS } }];
    if (lastTool(r) === 'submit_review') return [{ name: 'submit_review', args: { report } }];
    if (lastTool(r) === 'submit_report') return [{ name: 'submit_report', args: report }];
    if (r.contents.length === 1) return r.tools.slice(0, -1).map((t) => ({ name: t.name, args: { zone: 'Z1' } }));
    return [{ name: 'submit_finding', args: finding }];
  };
  return {
    name: 'fake',
    generate: async (r) => {
      log.push({ ...r, contents: [...r.contents] });
      const toolCalls = answer(r) ?? standard(r);
      return { content: { role: 'model', parts: [] }, toolCalls, usage, latency_ms: 10, wait_ms: 0, retries: 0 };
    },
  };
}

async function run(model: AgentModel, signal = new AbortController().signal) {
  const events: RunEvent[] = [];
  await runFarmCheck({ question: '', language: 'en', farm }, model, (e) => events.push(e), signal);
  const all = <T extends RunEvent['type']>(type: T) => events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);
  return { events, all };
}

afterEach(() => vi.restoreAllMocks());

describe('farm check run', () => {
  it('plans, runs four agents, reports, and totals the tokens', async () => {
    const { events, all } = await run(fakeModel());
    expect(all('agent_done').map((e) => e.agent).sort()).toEqual(['crop_case', 'finance', 'water', 'weather']);
    expect(all('agent_done').at(-1)!.agent).toBe('water');
    expect(all('call')).toHaveLength(10);
    expect(all('finished')[0].totals).toMatchObject({ calls: 10, input_tokens: 1000, output_tokens: 200, thinking_tokens: 50, total_tokens: 1250 });
    expect(all('report')[0].report.actions[0]).toMatchObject({ kind: 'schedule_irrigation', duration_minutes: 30, safety_note: null });
    expect(all('tool').every((t) => t.ok)).toBe(true);
    expect(events.at(-1)!.type).toBe('finished');
  });

  it('gives the water agent what the other agents found', async () => {
    const log: ModelRequest[] = [];
    await run(fakeModel(undefined, log));
    const water = log.find((r) => nameOf(r) === 'Water Agent')!;
    expect(water.contents[0].parts![0].text).toContain('Weather Agent (weather)');
  });

  it('runs only the agents that were planned', async () => {
    const { all } = await run(
      fakeModel((r) =>
        lastTool(r) === 'submit_plan'
          ? [{ name: 'submit_plan', args: { goal: 'g', steps: [{ agent: 'finance', task: 'money' }] } }]
          : undefined
      )
    );
    expect(all('agent_started').map((e) => e.agent)).toEqual(['finance']);
    expect(all('call')).toHaveLength(4);
  });

  it('asks one follow-up question and then writes the report', async () => {
    const { all } = await run(
      fakeModel((r) =>
        lastTool(r) === 'submit_review'
          ? [{ name: 'submit_review', args: { follow_up: { agent: 'water', question: 'Rain is coming. Still water?' } } }]
          : undefined
      )
    );
    expect(all('follow_up')).toHaveLength(1);
    expect(all('agent_done').filter((e) => e.agent === 'water')).toHaveLength(2);
    expect(all('report')).toHaveLength(1);
  });

  it('sends an invalid result back to be corrected', async () => {
    let tries = 0;
    const { all } = await run(
      fakeModel((r) =>
        lastTool(r) === 'submit_plan' && tries++ === 0 ? [{ name: 'submit_plan', args: { goal: 'g', steps: [{ agent: 'drone', task: 'x' }] } }] : undefined
      )
    );
    expect(tries).toBe(2);
    expect(all('report')).toHaveLength(1);
  });

  it('still reports when one agent never finishes, and names it', async () => {
    const { all } = await run(fakeModel((r) => (nameOf(r) === 'Finance Agent' ? [] : undefined)));
    expect(all('agent_failed').map((e) => e.agent)).toEqual(['finance']);
    expect(all('report')[0].report.failed_agents).toEqual(['finance']);
  });

  it('lists the agents\' advice when Core cannot write the report', async () => {
    const standard = fakeModel();
    const { events, all } = await run({
      name: 'fake',
      generate: async (r) => {
        if (lastTool(r) === 'submit_review') throw new ModelError('MODEL_UNAVAILABLE', 'busy');
        return standard.generate(r);
      },
    });
    expect(all('error')[0].code).toBe('MODEL_UNAVAILABLE');
    expect(all('report')).toHaveLength(1);
    expect(all('report')[0].report).toMatchObject({ partial: true, failed_agents: [], overall_risk: 'low' });
    expect(all('report')[0].report.actions).toHaveLength(4);
    // Nothing that was not compared by Core may be bookable.
    expect(all('report')[0].report.actions.every((a) => a.kind === 'advice')).toBe(true);
    expect(events.at(-1)!.type).toBe('finished');
  });

  it('names the agents that never ran when the quota runs out halfway', async () => {
    const standard = fakeModel();
    const { all } = await run({
      name: 'fake',
      generate: async (r) => {
        if (nameOf(r) === 'Water Agent') throw new ModelError('QUOTA_EXCEEDED', 'used up');
        return standard.generate(r);
      },
    });
    expect(all('error')[0].code).toBe('QUOTA_EXCEEDED');
    expect(all('report')[0].report).toMatchObject({ partial: true, failed_agents: ['water'] });
  });

  it('stops with a clear error when the quota is used up', async () => {
    const { all } = await run({ name: 'fake', generate: async () => { throw new ModelError('QUOTA_EXCEEDED', 'used up'); } });
    expect(all('error')[0].code).toBe('QUOTA_EXCEEDED');
    expect(all('report')).toHaveLength(0);
    expect(all('call')[0].call.ok).toBe(false);
    expect(all('finished')).toHaveLength(1);
  });
});

describe('safety rules', () => {
  const water = { title: 't', reason: 'r', priority: 'high' as const, kind: 'schedule_irrigation' as const, zone: 'Z1', date: '2026-12-23', duration_minutes: 30 };
  const one = (change: object) => applySafetyRules([{ ...water, ...change }], farm)[0];

  it('blocks watering on a day with heavy rain, or that is already scheduled', () => {
    expect(one({ date: '2026-12-24' })).toMatchObject({ kind: 'advice', safety_note: 'RAIN_EXPECTED' });
    expect(one({ date: '2026-12-25' })).toMatchObject({ kind: 'advice', safety_note: 'ALREADY_SCHEDULED' });
  });

  it('blocks unknown zones, past dates and missing details, and limits the minutes', () => {
    for (const change of [{ zone: 'Z9' }, { date: '2026-12-21' }, { date: '2027-01-15' }, { duration_minutes: undefined }]) {
      expect(one(change).safety_note).toBe('INCOMPLETE');
    }
    expect(one({ duration_minutes: 900 }).duration_minutes).toBe(120);
  });
});

describe('tools and Gemini details', () => {
  it('reads the farm numbers correctly', () => {
    expect(farmTools.finance.run(farm, {})).toMatchObject({ profit_so_far: 900, average_sale_price_per_kg: 25 });
    const water = farmTools.irrigation.run(farm, {}) as { zones: Array<{ days_since_last_watering: number | null }> };
    expect(water.zones.map((z) => z.days_since_last_watering)).toEqual([12, null]);
    expect(farmTools.risk.run(farm, { zone: 'Z1' })).toMatchObject({ risk_level: 'HIGH' });
    expect(() => farmTools.risk.run(farm, { zone: 'Z7' })).toThrow(/Valid zones: Z1, Z2/);
  });

  it('counts thinking tokens separately from output', () => {
    expect(readUsage({ promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 3, totalTokenCount: 17 })).toMatchObject({
      input_tokens: 10, output_tokens: 4, thinking_tokens: 3, total_tokens: 17,
    });
  });

  it('waits for a per-minute limit but not for a daily one', () => {
    const limit = (message: string) => new ApiError({ status: 429, message });
    expect(retryDelayMs(limit('{"retryDelay": "7s"}'), 0)).toBe(7500);
    expect(retryDelayMs(limit('GenerateRequestsPerDayPerProjectPerModel "retryDelay":"7s"'), 0)).toBeNull();
    expect(retryDelayMs(new ApiError({ status: 400, message: 'bad' }), 0)).toBeNull();
  });

  it('waits about half a minute in total while Gemini is overloaded', () => {
    const busy = new ApiError({ status: 503, message: 'high demand' });
    const waits = [0, 1, 2, 3].map((attempt) => retryDelayMs(busy, attempt)!);
    const total = waits.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(30_000);
    expect(total).toBeLessThanOrEqual(34_000);
    expect(retryDelayMs(busy, 4)).toBeNull();
    expect(retryDelayMs(new ApiError({ status: 429, message: 'slow down' }), 2)).toBeNull();
  });

  it('drops personal details that are not part of the schema', () => {
    const parsed = runRequestSchema.parse({ farm: { ...farm, farmerProfile: { aadhaarNumber: '1' }, centroid: [73, 20] } });
    expect(JSON.stringify(parsed)).not.toMatch(/aadhaar|centroid/);
  });
});

describe('POST /agents/run', () => {
  const post = (app: ReturnType<typeof createApp>) =>
    request(app).post('/api/v1/agents/run').set('Authorization', 'Bearer t').send({ farm });

  it('streams one event per line', async () => {
    const res = await post(createApp(fakeModel())).buffer(true).parse((r, done) => {
      let body = '';
      r.on('data', (c) => (body += c));
      r.on('end', () => done(null, body));
    });
    const events = (res.body as string).trim().split('\n').map((l) => JSON.parse(l) as RunEvent);
    expect(events[0]).toEqual({ type: 'started', model: 'fake' });
    expect(events.at(-1)!.type).toBe('finished');
  });

  it('allows one run at a time for each account', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const model = fakeModel();
    const app = createApp({ name: 'slow', generate: async (r) => { await gate; return model.generate(r); } });
    const server = app.listen(0);
    const first = request(server).post('/api/v1/agents/run').set('Authorization', 'Bearer t').send({ farm }).then((r) => r);
    await new Promise((r) => setTimeout(r, 100));
    const second = await request(server).post('/api/v1/agents/run').set('Authorization', 'Bearer t').send({ farm });
    expect(second.status).toBe(409);
    release();
    expect((await first).status).toBe(200);
    server.close();
  });
});

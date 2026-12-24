import type { Request } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ModelError, type AgentModel, type ModelRequest } from '../src/modules/agents/model.js';
import { isLocalDevelopment } from '../src/modules/assistant/assistant.routes.js';
import { PAGES } from '../src/modules/assistant/assistant.js';

vi.mock('../src/lib/supabase.js', async (original) => ({
  ...(await original<object>()),
  createAnonSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1', email: 'test@example.test' } }, error: null }) },
  }),
}));
vi.mock('../src/config/env.js', async (original) => {
  const real = await original<{ env: object }>();
  return { ...real, env: { ...real.env, NODE_ENV: 'test', DATA_GOV_API_KEY: '', ASSISTANT_QUESTIONS_PER_DAY: 2 }, isSupabaseConfigured: true };
});

const farm = {
  today: '2026-12-24', region: 'Maharashtra', currency: 'INR',
  zones: [{ ref: 'Z1', area_acres: 1, crop_name: 'Tomato', growth_stage: 'Flowering', stage_source: 'farmer_confirmed', planting_date: null }],
  weather: null, irrigations: [], activities: [], harvests: [], sales: [], soil: null, crop_scan: null,
  expenses: [{ date: '2026-12-01', category: 'Labour', amount: 600 }],
};

/** Reads the finance tool first when there is one, then answers. */
function fakeModel(answer: object, log: ModelRequest[] = []): AgentModel {
  const usage = { input_tokens: 1, output_tokens: 1, thinking_tokens: 0, cached_tokens: 0, total_tokens: 2 };
  return {
    name: 'fake',
    generate: async (r) => {
      log.push({ ...r, contents: [...r.contents] });
      const readFirst = r.contents.length === 1 && r.tools.length > 1;
      const toolCalls = readFirst ? [{ name: 'get_finance_summary', args: {} }] : [{ name: 'answer_farmer', args: answer as Record<string, unknown> }];
      return { content: { role: 'model', parts: [] }, toolCalls, usage, latency_ms: 1, wait_ms: 0, retries: 0 };
    },
  };
}
const ask = (model: AgentModel, body: object, app = createApp(model)) =>
  request(app).post('/api/v1/assistant/ask').set('Authorization', 'Bearer t').send(body);

afterEach(() => vi.restoreAllMocks());

describe('POST /assistant/ask', () => {
  it('answers from farm data, with the earlier conversation', async () => {
    const log: ModelRequest[] = [];
    const res = await ask(fakeModel({ reply: 'You spent 600 rupees.', language: 'en', open_page: 'expenses' }, log), {
      message: 'And in total?', farm, history: [{ role: 'user', text: 'What did labour cost?' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ reply: 'You spent 600 rupees.', language: 'en', open_page: 'expenses' });
    expect(log[0].contents[0].parts![0].text).toContain('Farmer: What did labour cost?');
    expect(JSON.stringify(log[1].contents)).toContain('"recorded_expenses":600');
  });

  it('offers no farm tools when there is no farm', async () => {
    const log: ModelRequest[] = [];
    const res = await ask(fakeModel({ reply: 'नमस्ते', language: 'hi' }, log), { message: 'नमस्ते', language: 'hi' });
    expect(res.body.data).toEqual({ reply: 'नमस्ते', language: 'hi', open_page: null });
    expect(log[0].tools.map((t) => t.name)).toEqual(['answer_farmer']);
  });

  it('passes Gemini problems on, and stops at the daily limit', async () => {
    const down: AgentModel = { name: 'down', generate: async () => { throw new ModelError('QUOTA_EXCEEDED', 'used up'); } };
    const app = createApp(down);
    const first = await ask(down, { message: 'hi' }, app);
    expect([first.status, first.body.error.code]).toEqual([503, 'QUOTA_EXCEEDED']);
    await ask(down, { message: 'hi' }, app);
    const third = await ask(down, { message: 'hi' }, app);
    expect([third.status, third.body.error.code]).toEqual([429, 'DAILY_LIMIT']);
  });

  it('needs a login outside local development', async () => {
    const res = await request(createApp(fakeModel({}))).post('/api/v1/assistant/ask').send({ message: 'hi' });
    expect(res.status).toBe(401);
    const from = (remoteAddress: string, headers = {}) => ({ socket: { remoteAddress }, headers }) as unknown as Request;
    expect(isLocalDevelopment(from('127.0.0.1'), 'development')).toBe(true);
    expect(isLocalDevelopment(from('::ffff:127.0.0.1'), 'development')).toBe(true);
    expect(isLocalDevelopment(from('127.0.0.1'), 'production')).toBe(false);
    expect(isLocalDevelopment(from('10.0.0.4'), 'development')).toBe(false);
    expect(isLocalDevelopment(from('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' }), 'development')).toBe(false);
  });

  it('keeps its page list in step with the web app', async () => {
    const { readFileSync } = await import('node:fs');
    const web = readFileSync('../src/lib/assistant.ts', 'utf8');
    for (const page of Object.keys(PAGES)) expect(web).toContain(`  ${page}: '/`);
  });
});

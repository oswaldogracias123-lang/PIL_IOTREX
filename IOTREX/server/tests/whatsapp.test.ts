import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { AgentModel, ModelRequest } from '../src/modules/agents/model.js';
import { createSender } from '../src/modules/whatsapp/cloudApi.js';
import { LinkStore } from '../src/modules/whatsapp/links.js';

vi.mock('../src/lib/supabase.js', async (original) => ({
  ...(await original<object>()),
  createAnonSupabaseClient: () => ({
    auth: { getUser: async (token: string) => ({ data: { user: { id: token, email: 'test@example.test' } }, error: null }) },
  }),
}));
vi.mock('../src/config/env.js', async (original) => {
  const real = await original<{ env: object }>();
  return { ...real, env: { ...real.env, NODE_ENV: 'test', ASSISTANT_QUESTIONS_PER_DAY: 3 }, isSupabaseConfigured: true };
});

const config = { accessToken: 'token', phoneNumberId: '111', appSecret: 'secret', verifyToken: 'verify-me', number: '15550001111' };
const PHONE = '919800000001';
const farm = {
  today: '2020-01-01', region: 'Maharashtra', currency: 'INR',
  zones: [{ ref: 'Z1', area_acres: 1, crop_name: 'Tomato', growth_stage: 'Flowering', stage_source: 'farmer_confirmed', planting_date: null }],
  weather: null, irrigations: [], activities: [], harvests: [], sales: [], soil: null, crop_scan: null, expenses: [],
};

function setup({ links = new LinkStore(null), fail = false } = {}) {
  const sent: Array<{ to: string; text: string }> = [];
  const asked: ModelRequest[] = [];
  const usage = { input_tokens: 1, output_tokens: 1, thinking_tokens: 0, cached_tokens: 0, total_tokens: 2 };
  const model: AgentModel = {
    name: 'fake',
    generate: async (r) => {
      asked.push({ ...r, contents: [...r.contents] });
      if (fail) throw new Error('down');
      return { content: { role: 'model', parts: [] }, toolCalls: [{ name: 'answer_farmer', args: { reply: 'Water Z1 now.', language: 'en' } }], usage, latency_ms: 1, wait_ms: 0, retries: 0 };
    },
  };
  const app = createApp(model, undefined, { config, links, send: async (to, text) => void sent.push({ to, text }) });
  let id = 0;
  const deliver = (body: string, signature = `sha256=${crypto.createHmac('sha256', config.appSecret).update(body).digest('hex')}`) =>
    request(app).post('/api/v1/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(body);
  const message = (text: string | null, extra = {}, phoneNumberId = config.phoneNumberId) =>
    JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: '1', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp', metadata: { phone_number_id: phoneNumberId },
        messages: [{ id: `wamid.${++id}`, from: PHONE, timestamp: String(Math.floor(Date.now() / 1000)), ...(text === null ? { type: 'audio', audio: { id: '5' } } : { type: 'text', text: { body: text } }), ...extra }],
      } }] }],
    });
  /** Sends a message as a farmer and returns the reply. */
  const chat = async (text: string | null) => {
    const before = sent.length;
    expect((await deliver(message(text))).status).toBe(200);
    await vi.waitFor(() => expect(sent.length).toBe(before + 1));
    return sent.at(-1)!.text;
  };
  const api = (method: 'get' | 'post' | 'put' | 'delete', route: string, user = 'user-1') =>
    request(app)[method](`/api/v1/whatsapp/${route}`).set('Authorization', `Bearer ${user}`);
  const getCode = async (language = 'en', user = 'user-1') => {
    const res = await api('post', 'link', user).send({ language, farm });
    return new URL(res.body.data.url).searchParams.get('text')!;
  };
  return { app, sent, asked, deliver, message, chat, api, getCode, links };
}

afterEach(() => vi.unstubAllGlobals());

describe('webhook', () => {
  it('answers the check of the Meta dashboard only with the right token', async () => {
    const { app } = setup();
    const check = (token: string) => request(app).get('/api/v1/whatsapp/webhook').query({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '42' });
    const good = await check('verify-me');
    expect([good.status, good.text]).toEqual([200, '42']);
    expect((await check('wrong')).status).toBe(403);
  });

  it('refuses messages that Meta did not sign', async () => {
    const { deliver, message, sent } = setup();
    expect((await deliver(message('hi'), 'sha256=00')).status).toBe(401);
    expect((await deliver(message('hi'), '')).status).toBe(401);
    expect(sent).toEqual([]);
  });

  it('answers a repeated delivery once and ignores other events, old messages and other numbers', async () => {
    const { deliver, message, sent } = setup();
    const body = message('hi');
    await deliver(body);
    await deliver(body);
    await deliver(JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '111' }, statuses: [{ id: 'x', status: 'read' }] } }] }] }));
    await deliver(message('hi', { timestamp: '1500000000' }));
    await deliver(message('hi', {}, '222'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toHaveLength(1);
  });
});

describe('chat', () => {
  it('links a number with a code that works once, then answers from the farm data', async () => {
    const { chat, api, asked, getCode } = setup();
    expect(await chat('Should I water?')).toContain('Connect WhatsApp');
    expect(asked).toHaveLength(0);

    const code = await getCode();
    expect(await chat(code)).toContain('Connected to IOTREX');
    expect((await api('get', 'status')).body.data).toEqual({ configured: true, phone_ending: '0001' });
    expect((await api('get', 'status', 'user-2')).body.data.phone_ending).toBeNull();
    expect(await chat(code)).toContain('wrong or older');

    expect(await chat('Should I water?')).toBe('Water Zone 1 now.');
    const prompt = asked[0].contents[0].parts![0].text!;
    expect(prompt).toContain('Z1 Tomato');
    expect(prompt).not.toContain('2020-01-01');
    expect(JSON.stringify(asked)).not.toContain(PHONE);
    await chat('And tomorrow?');
    expect(asked[1].contents[0].parts![0].text).toContain('You: Water Z1 now.');
  });

  it('speaks the language of the app, reads only text and forgets the farmer after STOP', async () => {
    const { chat, api, getCode, links } = setup();
    expect(await chat(await getCode('hi'))).toContain('जुड़ गया');
    expect(await chat(null)).toContain('टाइप करें');
    expect(await chat('stop')).toContain('हटा दिया');
    expect(links.byPhone(PHONE)).toBeNull();
    expect((await api('put', 'farm').send({ language: 'hi', farm })).status).toBe(404);
  });

  it('says so when the AI fails or the daily limit is reached', async () => {
    const down = setup({ fail: true });
    await down.chat(await down.getCode());
    expect(await down.chat('hi')).toContain('could not get an answer');
    const busy = setup();
    await busy.chat(await busy.getCode());
    for (let i = 0; i < 3; i++) expect(await busy.chat('hi')).toBe('Water Zone 1 now.');
    expect(await busy.chat('hi')).toContain('limit for today');
  });

  it('tells how old the farm data is', async () => {
    const { chat, getCode, links } = setup();
    await chat(await getCode());
    links.byPhone(PHONE)!.updatedAt = Date.now() - 3 * 86_400_000;
    expect(await chat('hi')).toContain('Farm data from');
  });
});

describe('links and sending', () => {
  it('keeps links after a restart', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'iotrex-'));
    const file = path.join(dir, 'data', 'links.json');
    const store = new LinkStore(file);
    store.useCode(store.createCode('user-1', { language: 'mr', farm: null }), PHONE);
    expect(new LinkStore(file).byPhone(PHONE)).toMatchObject({ userId: 'user-1', language: 'mr' });
    rmSync(dir, { recursive: true });
  });

  it('needs a login, and says when WhatsApp is not set up', async () => {
    expect((await request(setup().app).post('/api/v1/whatsapp/link').send({})).status).toBe(401);
    const app = createApp(undefined, undefined, { config: null });
    const status = await request(app).get('/api/v1/whatsapp/status').set('Authorization', 'Bearer user-1');
    expect(status.body.data.configured).toBe(false);
    expect((await request(app).post('/api/v1/whatsapp/webhook').send({})).status).toBe(503);
  });

  it('sends in the format of the Cloud API and reports a refusal', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await createSender(config)(PHONE, 'hello');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.0\/111\/messages$/);
    expect(JSON.parse(init.body as string)).toMatchObject({ messaging_product: 'whatsapp', to: PHONE, type: 'text', text: { body: 'hello' } });
    fetchMock.mockResolvedValueOnce(new Response('{"error":{"code":190,"message":"expired"}}', { status: 401 }));
    await expect(createSender(config)(PHONE, 'hello')).rejects.toThrow('code 190');
  });
});

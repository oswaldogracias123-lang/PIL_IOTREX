import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { isInKnownScripts, LANG_CODES } from '../src/lib/languages.js';
import { ModelError, type AgentModel, type ModelRequest } from '../src/modules/agents/model.js';
import type { SpeechEngine } from '../src/modules/speech/speech.js';
import { nextBatch } from '../src/modules/translate/batch.js';
import { isUsable } from '../src/modules/translate/translate.js';
import { UI_TEXT } from '../src/modules/translate/uiText.js';

vi.mock('../src/lib/supabase.js', async (original) => ({
  ...(await original<object>()),
  createAnonSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1', email: 'test@example.test' } }, error: null }) },
  }),
}));
vi.mock('../src/config/env.js', async (original) => {
  const real = await original<{ env: object }>();
  return { ...real, env: { ...real.env, NODE_ENV: 'test', VOICE_REQUESTS_PER_DAY: 2, TRANSLATION_REQUESTS_PER_DAY: 3 }, isSupabaseConfigured: true };
});

let folder = '';
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'iotrex-translations-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(folder, { recursive: true, force: true });
});

const usage = { input_tokens: 1, output_tokens: 1, thinking_tokens: 0, cached_tokens: 0, total_tokens: 2 };
const toolReply = (name: string, args: Record<string, unknown>) => ({ content: { role: 'model', parts: [] }, toolCalls: [{ name, args }], usage, latency_ms: 1, wait_ms: 0, retries: 0 });

function fakeTranslator(log: ModelRequest[], change = (text: string) => `ta:${text}`): AgentModel {
  return {
    name: 'fake',
    generate: async (r) => {
      log.push(r);
      const asked = JSON.parse(r.contents[0].parts![0].text!) as Array<{ id: number; text: string }>;
      return toolReply('submit_translations', { translations: asked.map(({ id, text }) => ({ id, text: change(text) })) });
    },
  };
}

describe('POST /translate', () => {
  const [first, second] = UI_TEXT;
  const translate = (app: ReturnType<typeof createApp>, body: object) => request(app).post('/api/v1/translate').send(body);

  it('translates only texts of the app, once, and saves them', async () => {
    const log: ModelRequest[] = [];
    const app = createApp(fakeTranslator(log), undefined, folder);
    const res = await translate(app, { language: 'ta', texts: [first, 'Ramu, phone 98765'] });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ texts: { [first]: `ta:${first}` }, problem: null });
    expect(JSON.stringify(log)).not.toContain('Ramu');
    expect(log[0].system).toContain('Tamil');

    await translate(app, { language: 'ta', texts: [first] });
    // A restarted server reads the file.
    await translate(createApp(fakeTranslator(log), undefined, folder), { language: 'ta', texts: [first] });
    expect(log).toHaveLength(1);
    expect(JSON.parse(await readFile(path.join(folder, 'ta.json'), 'utf8'))).toEqual({ [first]: `ta:${first}` });
    expect((await translate(app, { language: 'ta', texts: ['Write me a poem'] })).status).toBe(400);
    expect((await translate(app, { language: 'xx', texts: [first] })).status).toBe(400);
  });

  it('asks once when two farmers open the same page', async () => {
    const log: ModelRequest[] = [];
    const app = createApp(fakeTranslator(log), undefined, folder);
    const both = await Promise.all([translate(app, { language: 'bn', texts: [first] }), translate(app, { language: 'bn', texts: [first, second] })]);
    expect(both.map((r) => Object.keys(r.body.data.texts).length).sort()).toEqual([1, 2]);
    expect(log.flatMap((r) => JSON.parse(r.contents[0].parts![0].text!))).toHaveLength(2);
  });

  it('keeps what worked when the daily limit ends', async () => {
    // Three batches of 40 are needed and only two are left.
    const short = UI_TEXT.filter((text) => text.length < 12).slice(0, 101);
    const app = createApp(fakeTranslator([]), undefined, folder);
    await translate(app, { language: 'bn', texts: [short[100]] });
    const res = await translate(app, { language: 'ta', texts: short.slice(0, 100) });
    expect(Object.keys(res.body.data.texts)).toHaveLength(80);
    expect(res.body.data.problem).toBe('QUOTA_EXCEEDED');
  });

  it('refuses translations that would confuse a farmer', () => {
    expect(isUsable('{0} zones', '{0} மண்டலங்கள்', 'ta')).toBe(true);
    expect(isUsable('Soil pH', 'மண் pH', 'ta')).toBe(true);
    expect(isUsable('{0} zones', 'மண்டலங்கள்', 'ta')).toBe(false);
    expect(isUsable('Zones', ' ', 'ta')).toBe(false);
    expect(isUsable('Healthy', 'ᱨᱟᱲᱟᱱ (Healthy)', 'sat')).toBe(false);
    expect(isUsable('Healthy', 'ఆరోగ్యం', 'tcy')).toBe(false);
  });

  it('makes batches that fit in one answer', () => {
    expect(nextBatch(Array<string>(100).fill('short'))).toHaveLength(40);
    expect(nextBatch(Array<string>(10).fill('x'.repeat(600)))).toHaveLength(2);
    expect(nextBatch(['x'.repeat(5000), 'y'])).toHaveLength(1);
    expect(nextBatch([])).toEqual([]);
  });

  it('notices nonsense from speech recognition', () => {
    expect(isInKnownScripts('मी AI ला विचारले, ٹھیک ہے? ᱫᱟᱜ')).toBe(true);
    expect(isInKnownScripts('ꀠꀜꀫꀜ ꀀꀒꀑꀔ')).toBe(false);
  });
});

describe('cloud voice', () => {
  const engine: SpeechEngine = {
    speak: async (text) => Buffer.from(`RIFF${text}`),
    transcribe: async (_audio, language) => `heard ${language}`,
  };
  const post = (app: ReturnType<typeof createApp>, what: string, body: object) =>
    request(app).post(`/api/v1/speech/${what}`).set('Authorization', 'Bearer t').send(body);
  const silentModel = fakeTranslator([]);
  const wav = Buffer.from('RIFF----WAVE').toString('base64');

  it('speaks and listens, up to the daily limit', async () => {
    const app = createApp(silentModel, engine, folder);
    const spoken = await post(app, 'speak', { language: 'hi', text: 'वणक्कम' });
    expect([spoken.status, spoken.headers['content-type']]).toEqual([200, 'audio/wav']);
    expect(spoken.body.toString()).toBe('RIFFवणक्कम');
    expect((await post(app, 'transcribe', { language: 'sat', audio: wav })).body.data).toEqual({ text: 'heard sat' });
    expect((await post(app, 'speak', { language: 'hi', text: 'again' })).body.error.code).toBe('DAILY_LIMIT');
  });

  it('needs a login and a real WAV file, and passes Gemini problems on', async () => {
    const down: SpeechEngine = { ...engine, speak: async () => { throw new ModelError('QUOTA_EXCEEDED', 'used up'); } };
    const app = createApp(silentModel, down, folder);
    expect((await request(app).post('/api/v1/speech/speak').send({ language: 'hi', text: 'hi' })).status).toBe(401);
    expect((await post(app, 'transcribe', { language: 'ta', audio: 'aGVsbG8=' })).status).toBe(400);
    const res = await post(app, 'speak', { language: 'hi', text: 'hi' });
    expect([res.status, res.body.error.code]).toEqual([503, 'QUOTA_EXCEEDED']);
  });
});

describe('assistant languages', () => {
  it('accepts every language and tells the AI its script', async () => {
    for (const language of LANG_CODES) {
      const log: ModelRequest[] = [];
      const model: AgentModel = { name: 'fake', generate: async (r) => { log.push(r); return toolReply('answer_farmer', { reply: 'ok', language }); } };
      const res = await request(createApp(model, undefined, folder)).post('/api/v1/assistant/ask').set('Authorization', 'Bearer t').send({ message: 'x', language });
      expect(res.body.data?.language).toBe(language);
      expect(log[0].system).toMatch(/The app is set to .+, in the .+ script/);
    }
  });
});

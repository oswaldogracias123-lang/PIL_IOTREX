import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { isInKnownScripts, LANG_CODES } from '../src/lib/languages.js';
import { ModelError, type AgentModel, type ModelRequest } from '../src/modules/agents/model.js';
import type { SpeechEngine } from '../src/modules/speech/speech.js';

vi.mock('../src/lib/supabase.js', async (original) => ({
  ...(await original<object>()),
  createAnonSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1', email: 'test@example.test' } }, error: null }) },
  }),
}));
vi.mock('../src/config/env.js', async (original) => {
  const real = await original<{ env: object }>();
  return { ...real, env: { ...real.env, NODE_ENV: 'test', VOICE_REQUESTS_PER_DAY: 2 }, isSupabaseConfigured: true };
});

afterEach(() => {
  vi.restoreAllMocks();
});

const usage = { input_tokens: 1, output_tokens: 1, thinking_tokens: 0, cached_tokens: 0, total_tokens: 2 };
const toolReply = (name: string, args: Record<string, unknown>) => ({ content: { role: 'model', parts: [] }, toolCalls: [{ name, args }], usage, latency_ms: 1, wait_ms: 0, retries: 0 });

const silentModel: AgentModel = { name: 'fake', generate: async () => toolReply('answer_farmer', {}) };

describe('speech recognition', () => {
  it('notices nonsense', () => {
    expect(isInKnownScripts('मी AI ला विचारले, ठीक है?')).toBe(true);
    expect(isInKnownScripts('ꀠꀜꀫꀜ ꀀꀒꀑꀔ')).toBe(false);
  });
});

describe('cloud voice', () => {
  const engine: SpeechEngine = {
    speak: async (text) => (async function* () { yield Buffer.from('sound '); yield Buffer.from(text); })(),
    transcribe: async (_audio, language) => `heard ${language}`,
  };
  const post = (app: ReturnType<typeof createApp>, what: string, body: object) =>
    request(app).post(`/api/v1/speech/${what}`).set('Authorization', 'Bearer t').send(body);
  const wav = Buffer.from('RIFF----WAVE').toString('base64');

  it('speaks and listens, up to the daily limit', async () => {
    const app = createApp(silentModel, engine);
    const spoken = await post(app, 'speak', { language: 'hi', text: 'नमस्ते' }).buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part)).on('end', () => done(null, Buffer.concat(parts)));
    });
    expect([spoken.status, spoken.headers['content-type']]).toEqual([200, 'audio/L16;rate=24000;channels=1']);
    expect(spoken.body.toString()).toBe('sound नमस्ते');
    expect((await post(app, 'transcribe', { language: 'mr', audio: wav })).body.data).toEqual({ text: 'heard mr' });
    expect((await post(app, 'speak', { language: 'hi', text: 'again' })).body.error.code).toBe('DAILY_LIMIT');
  });

  it('needs a login and a real WAV file, and passes Gemini problems on', async () => {
    const down: SpeechEngine = { ...engine, speak: async () => { throw new ModelError('QUOTA_EXCEEDED', 'used up'); } };
    const app = createApp(silentModel, down);
    expect((await request(app).post('/api/v1/speech/speak').send({ language: 'hi', text: 'hi' })).status).toBe(401);
    expect((await post(app, 'transcribe', { language: 'mr', audio: 'aGVsbG8=' })).status).toBe(400);
    const res = await post(app, 'speak', { language: 'hi', text: 'hi' });
    expect([res.status, res.body.error.code]).toEqual([503, 'QUOTA_EXCEEDED']);
  });
});

describe('assistant languages', () => {
  it('accepts every language and tells the AI its script', async () => {
    for (const language of LANG_CODES) {
      const log: ModelRequest[] = [];
      const model: AgentModel = { name: 'fake', generate: async (r) => { log.push(r); return toolReply('answer_farmer', { reply: 'ok', language }); } };
      const res = await request(createApp(model)).post('/api/v1/assistant/ask').set('Authorization', 'Bearer t').send({ message: 'x', language });
      expect(res.body.data?.language).toBe(language);
      expect(log[0].system).toMatch(/The app is set to .+, in the .+ script/);
    }
  });
});

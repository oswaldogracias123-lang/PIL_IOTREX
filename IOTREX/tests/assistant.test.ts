import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAssistant, listen, pickVoice, sayZoneRefs, simpleCommand, speak, withZoneRefs } from '@/lib/assistant';

const zones = { Z1: { id: 'a', name: 'North plot', cropName: 'Tomato' }, Z2: { id: 'b', name: 'North', cropName: 'Onion' } };
const voice = (lang: string, name = lang) => ({ lang, name, localService: true });

afterEach(() => vi.unstubAllGlobals());

describe('voice assistant', () => {
  it('hides zone names from the AI, also in the history', async () => {
    expect(withZoneRefs('Water north plot, not North or Northern.', zones)).toBe('Water Z1, not Z2 or Northern.');
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ success: true, data: { reply: 'ok', language: 'en', open_page: null } })));
    vi.stubGlobal('fetch', fetchMock);
    await askAssistant(
      { message: 'North plot?', language: 'en', history: [{ id: '1', role: 'user', text: 'About North plot' }], farm: null, zones },
      't', new AbortController().signal
    );
    expect(String(fetchMock.mock.calls[0][1].body)).not.toContain('North');
  });

  it('finds a voice of exactly the language', () => {
    const voices = [voice('en-US'), voice('hi_IN', 'Lekha'), voice('hi-IN', 'Google हिन्दी'), voice('bn-BD'), voice('bn-IN')];
    expect(pickVoice(voices, 'hi')?.name).toBe('Google हिन्दी');
    expect(pickVoice(voices, 'bn')?.lang).toBe('bn-IN');
    expect(pickVoice(voices, 'mr')).toBeNull();
    expect(pickVoice(voices, 'en')?.lang).toBe('en-US');
    expect(pickVoice([voice('en-US')], 'hi')).toBeNull();
  });

  it('says zones as words', () => {
    expect(sayZoneRefs('Water Z1 and Z12, not AZ3.', 'en')).toBe('Water Zone 1 and Zone 12, not AZ3.');
    expect(sayZoneRefs('Z1 में पानी दें', 'hi')).toBe('ज़ोन एक में पानी दें');
  });

  describe('speaking', () => {
    const spoken: Array<{ text: string; voice: { lang: string } | null; onend: () => void }> = [];
    const played: Array<{ at: number; samples: Float32Array }> = [];
    const setUp = (langs: string[], cloud: () => Promise<Response>) => {
      spoken.length = 0;
      played.length = 0;
      vi.stubGlobal('speechSynthesis', { getVoices: () => langs.map((l) => voice(l)), cancel: vi.fn(), speak: (u: (typeof spoken)[number]) => { spoken.push(u); u.onend(); } });
      vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
      const fetchMock = vi.fn((_url: string, _init: RequestInit) => cloud());
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };
    // The player lives as long as the page, so all tests share one.
    class FakeContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      createBuffer(_channels: number, length: number, rate: number) {
        const samples = new Float32Array(length);
        return { duration: length / rate, samples, copyToChannel: (from: Float32Array) => samples.set(from) };
      }
      createBufferSource() {
        const source = {
          buffer: null as null | { samples: Float32Array },
          onended: () => undefined as void,
          connect: () => undefined,
          stop: () => source.onended(),
          start: (at: number) => { played.push({ at, samples: source.buffer!.samples }); queueMicrotask(() => source.onended()); },
        };
        return source;
      }
    }
    beforeEach(() => vi.stubGlobal('AudioContext', FakeContext));

    /** 0.1 s of sound per 4800 bytes, split at any byte, as the network does. */
    const sound = (sizes: number[], failAtEnd = false) => async () => {
      const bytes = new Uint8Array(new Int16Array(sizes.reduce((a, b) => a + b) / 2).fill(16384).buffer);
      let from = 0;
      return new Response(new ReadableStream({
        pull(controller) {
          const size = sizes.shift();
          if (size) controller.enqueue(bytes.slice(from, (from += size)));
          else if (failAtEnd) controller.error(new Error('cut'));
          else controller.close();
        },
      }));
    };
    const say = (lang: 'en' | 'hi' | 'mr', accessToken: string | undefined = 't') =>
      new Promise<boolean>((done) => void speak('North plot', lang, done, { cloudText: 'Zone 1', accessToken }));

    it('uses the natural cloud voice in every language, without zone names', async () => {
      for (const lang of ['en', 'hi', 'mr'] as const) {
        const fetchMock = setUp(['en-IN', 'hi-IN'], sound([4800]));
        expect(await say(lang)).toBe(true);
        expect(played).toHaveLength(1);
        expect(spoken).toHaveLength(0);
        expect(fetchMock.mock.calls[0][1].body).toBe(`{"language":"${lang}","text":"Zone 1"}`);
      }
    });

    it('joins the pieces without a gap, a lost sample or noise', async () => {
      setUp([], sound([4801, 3, 4999, 2197]));
      expect(await say('en')).toBe(true);
      expect(played.reduce((n, p) => n + p.samples.length, 0)).toBe(6000);
      expect(played.every((p) => p.samples.every((s) => s === 0.5))).toBe(true);
      played.slice(1).forEach((p, i) => expect(p.at).toBeCloseTo(played[i].at + played[i].samples.length / 24000, 6));
    });

    it('works without a login on the own computer', async () => {
      const fetchMock = setUp(['en-IN'], sound([4800]));
      expect(await new Promise<boolean>((done) => void speak('Hello', 'en', done))).toBe(true);
      expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
      expect(played).toHaveLength(1);
    });

    it('uses the device voice when the cloud refuses or fails before the start', async () => {
      setUp(['hi-IN'], async () => new Response('{}', { status: 401 }));
      expect(await say('hi')).toBe(true);
      expect(await say('mr')).toBe(true);
      expect(spoken.map((u) => [u.text, u.voice?.lang])).toEqual([['North plot', 'hi-IN'], ['North plot', 'hi-IN']]);
    });

    it('does not start again from the beginning when the internet stops halfway', async () => {
      setUp(['hi-IN'], sound([9600], true));
      expect(await say('hi')).toBe(true);
      expect(played).toHaveLength(1);
      expect(spoken).toHaveLength(0);
    });
  });

  it('still opens pages without the AI', () => {
    expect(simpleCommand('Register a new farm')).toBe('register_farm');
    expect(simpleCommand('आज का मंडी भाव')).toBe('harvest');
    expect(simpleCommand('hello')).toBeNull();
  });

  it('reports partial words, one final sentence, and microphone problems', () => {
    const engines: Array<Record<string, (event?: unknown) => void>> = [];
    vi.stubGlobal('webkitSpeechRecognition', class { start = vi.fn(); abort = vi.fn(); constructor() { engines.push(this as never); } });
    const on = { partial: vi.fn(), text: vi.fn(), problem: vi.fn() };
    const result = (transcript: string, isFinal: boolean) => ({ results: [Object.assign([{ transcript }], { isFinal })] });
    listen('en', on);
    engines[0].onresult(result('will it', false));
    engines[0].onresult(result('will it rain', true));
    engines[0].onend();
    expect(on.partial).toHaveBeenCalledWith('will it');
    expect(on.text.mock.calls).toEqual([['will it rain']]);
    expect(on.problem).not.toHaveBeenCalled();
    listen('en', on);
    engines[1].onerror({ error: 'not-allowed' });
    engines[1].onend();
    expect(on.problem.mock.calls).toEqual([['blocked']]);
  });
});

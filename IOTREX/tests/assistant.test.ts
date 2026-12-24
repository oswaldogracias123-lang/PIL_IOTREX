import { afterEach, describe, expect, it, vi } from 'vitest';
import { askAssistant, listen, pickVoice, simpleCommand, speak, withZoneRefs } from '@/lib/assistant';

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

  describe('speaking', () => {
    const spoken: Array<{ text: string; voice: { lang: string } | null; onend: () => void }> = [];
    const played: string[] = [];
    const setUp = (langs: string[], cloud: () => Promise<Response>) => {
      spoken.length = 0;
      played.length = 0;
      vi.stubGlobal('speechSynthesis', { getVoices: () => langs.map((l) => voice(l)), cancel: vi.fn(), speak: (u: (typeof spoken)[number]) => { spoken.push(u); u.onend(); } });
      vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
      vi.stubGlobal('Audio', class { onended = () => undefined; src = ''; pause() {} async play() { played.push(this.src); queueMicrotask(() => this.onended()); } });
      URL.createObjectURL = () => 'blob:sound';
      URL.revokeObjectURL = () => undefined;
      const fetchMock = vi.fn((_url: string, _init: RequestInit) => cloud());
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };
    const sound = async () => new Response(new Blob(['RIFF']), { status: 200 });
    const say = (lang: 'hi' | 'mr' | 'ta') =>
      new Promise<boolean>((done) => void speak('North plot', lang, done, { cloudText: 'Z1', accessToken: 't' }));

    it('uses the voice of the device without any request', async () => {
      const fetchMock = setUp(['hi-IN'], sound);
      expect(await say('hi')).toBe(true);
      expect(spoken[0].text).toBe('North plot');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('uses the cloud voice for Marathi and Tamil, without zone names', async () => {
      const fetchMock = setUp(['hi-IN'], sound);
      expect(await say('mr')).toBe(true);
      expect(await say('ta')).toBe(true);
      expect(played).toHaveLength(2);
      expect(spoken).toHaveLength(0);
      expect(fetchMock.mock.calls.map(([, init]) => init.body)).toEqual(['{"language":"mr","text":"Z1"}', '{"language":"ta","text":"Z1"}']);
    });

    it('lets Hindi read Marathi when the cloud fails, but not Tamil', async () => {
      setUp(['hi-IN'], async () => new Response('{}', { status: 503 }));
      expect(await say('mr')).toBe(true);
      expect(spoken[0].voice?.lang).toBe('hi-IN');
      expect(await say('ta')).toBe(false);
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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { askAssistant, listen, pickVoice, simpleCommand, withZoneRefs } from '@/lib/assistant';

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

  it('finds a voice, and lets Hindi read Marathi', () => {
    const voices = [voice('en-US'), voice('hi_IN', 'Lekha'), voice('hi-IN', 'Google हिन्दी')];
    expect(pickVoice(voices, 'mr')?.name).toBe('Google हिन्दी');
    expect(pickVoice(voices, 'en')?.lang).toBe('en-US');
    expect(pickVoice([voice('en-US')], 'hi')).toBeNull();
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

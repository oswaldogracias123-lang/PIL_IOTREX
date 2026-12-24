import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMatcher, setPageLanguage, translateNow } from '@/lib/autoTranslate';
import { LANG_CODES, languageInfo } from '@/lib/languages';
import hi from '@/i18n/pages/hi.json';
import keptInEnglish from '@/i18n/pages/keptInEnglish.json';
import mr from '@/i18n/pages/mr.json';
import { createSentenceDetector, toBase64, toWav } from '@/lib/recorder';
import { UI_TEXT } from '../server/src/modules/translate/uiText';

describe('languages', () => {
  it('has English, Hindi and Marathi', () => {
    expect(LANG_CODES).toEqual(['en', 'hi', 'mr']);
    for (const code of LANG_CODES) {
      const { standIn, script } = languageInfo(code);
      if (standIn) expect(LANG_CODES).toContain(standIn);
      expect(script).not.toBe('');
      expect(() => new Intl.Locale(languageInfo(code).locale)).not.toThrow();
    }
  });

  it('keeps the list of app texts up to date', () => {
    expect(() => execFileSync('node', ['scripts/extract-ui-text.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('languages written by hand', () => {
  it('loads Hindi and Marathi when they are chosen', async () => {
    const { default: i18n, i18nReady } = await import('@/i18n');
    await i18nReady;
    expect(i18n.t('nav.settings')).toBe('Settings & Profile');
    await i18n.changeLanguage('mr');
    expect(i18n.t('settings.languageLabel')).toBe('भाषा निवडा');
    await i18n.changeLanguage('hi');
    expect(i18n.t('settings.languageLabel')).toBe('इंटरफ़ेस भाषा');
    await i18n.changeLanguage('en');
  });
});

describe('matching texts on the screen', () => {
  const match = createMatcher(['Healthy', '{0} zones', '{0} zones in {1}', 'Is it dry?']);
  it('finds the text and its values', () => {
    expect(match('Healthy')).toEqual({ key: 'Healthy', values: [] });
    expect(match('4 zones')).toEqual({ key: '{0} zones', values: ['4'] });
    expect(match('4 zones in North plot')).toEqual({ key: '{0} zones in {1}', values: ['4', 'North plot'] });
    expect(match('Is it dry')).toBeNull();
  });
  it('does not know what a farmer typed', () => {
    expect(match('My secret farm')).toBeNull();
  });
});

describe('page texts', () => {
  const placeholders = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();
  it.each([['hi', hi], ['mr', mr]] as Array<[string, Record<string, string>]>)('has every text in %s, with its values', (_code, texts) => {
    expect(UI_TEXT.filter((text) => !texts[text] && !keptInEnglish.includes(text))).toEqual([]);
    expect(Object.keys(texts).filter((text) => placeholders(text) !== placeholders(texts[text]))).toEqual([]);
  });
});

describe('translating the page', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(async () => {
    await setPageLanguage('en');
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('translates texts and placeholders, new ones too, and goes back to English, without a server', async () => {
    document.body.innerHTML = '<p> Cancel </p><b>Ramu farm 9876</b><input placeholder="Search…"><i translate="no">Cancel</i>';
    await setPageLanguage('hi');
    const [p, b, i] = ['p', 'b', 'i'].map((tag) => document.querySelector(tag)!);
    expect(p.textContent).toBe(' रद्द करें ');
    expect(b.textContent).toBe('Ramu farm 9876');
    expect(i.textContent).toBe('Cancel');
    expect(document.querySelector('input')!.placeholder).toBe(hi['Search…']);
    expect(document.documentElement.lang).toBe('hi-IN');

    // React changes the text of an element it already has.
    p.firstChild!.nodeValue = 'Harvest';
    await vi.waitFor(() => expect(p.textContent).toBe('कटाई'));
    expect(translateNow('Harvest')).toEqual({ text: 'कटाई', language: 'hi' });

    await setPageLanguage('mr');
    expect(p.textContent).toBe('काढणी');
    await setPageLanguage('en');
    expect(p.textContent).toBe('Harvest');
    expect(document.querySelector('input')!.placeholder).toBe('Search…');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe('recording a sentence', () => {
  const run = (levels: number[]) => {
    const next = createSentenceDetector();
    for (let i = 0; i < levels.length; i++) {
      const state = next(levels[i]);
      if (state !== 'continue') return `${state} at ${(i + 1) / 10}s`;
    }
    return 'continue';
  };
  const level = (value: number, seconds: number) => Array<number>(seconds * 10).fill(value);

  it('ends after a pause, not between words', () => {
    expect(run([...level(0.002, 1), ...level(0.1, 2), ...level(0.002, 1), ...level(0.1, 1), ...level(0.002, 3)])).toBe('done at 6.4s');
  });
  it('gives up when nobody speaks, also in a noisy place', () => {
    expect(run(level(0.002, 10))).toBe('silent at 7s');
    expect(run(level(0.05, 10))).toBe('silent at 7s');
  });
  it('stops a long speech at 15 seconds', () => {
    expect(run([...level(0.002, 1), ...level(0.1, 30)])).toBe('done at 15s');
  });
  it('writes a WAV file the server accepts', () => {
    const wav = toWav(new Float32Array([0, 1, -1]));
    expect(wav).toHaveLength(50);
    expect(toBase64(wav)).toMatch(/^UklGR/);
    expect(new DataView(wav.buffer).getInt16(46, true)).toBe(32767);
  });
});

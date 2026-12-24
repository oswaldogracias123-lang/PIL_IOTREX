import { apiRequest, type ApiResponse } from '@/lib/apiClient';
import type { FarmSnapshot, ZoneNames } from '@/lib/farmAgents';

export type LangCode = 'en' | 'hi' | 'mr';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

/** Must match PAGES in server/src/modules/assistant/assistant.ts. */
export const PAGE_PATHS = {
  my_farms: '/farms',
  register_farm: '/register-farm',
  crop_doctor: '/intelligence?tab=doctor',
  ai_agents: '/intelligence?tab=agents',
  soil: '/intelligence?tab=soil',
  weather: '/intelligence?tab=weather',
  crops: '/crops',
  expenses: '/finance?tab=expenses',
  harvest: '/finance?tab=harvest',
  reports: '/reports',
  notifications: '/notifications',
  settings: '/settings',
} as const;
export type PageName = keyof typeof PAGE_PATHS;

export interface AssistantAnswer {
  reply: string;
  language: LangCode;
  open_page: PageName | null;
}

const HISTORY_SENT = 6;
/** The server gives up after 25 seconds. */
const ANSWER_TIMEOUT_MS = 30_000;

/** Swaps the farmer's own zone names for Z1, Z2… so the names are not sent to the AI. */
export function withZoneRefs(text: string, zones: ZoneNames): string {
  return Object.entries(zones)
    .filter(([, zone]) => zone.name.trim().length > 1)
    .sort(([, a], [, b]) => b.name.length - a.name.length)
    .reduce((result, [ref, zone]) => {
      const escaped = zone.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return result.replace(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu'), ref);
    }, text);
}

export function askAssistant(
  question: { message: string; language: LangCode; history: ChatMessage[]; farm: FarmSnapshot | null; zones: ZoneNames },
  accessToken: string | undefined,
  signal: AbortSignal
): Promise<ApiResponse<AssistantAnswer>> {
  const { message, language, history, farm, zones } = question;
  return apiRequest<AssistantAnswer>('/assistant/ask', {
    method: 'POST',
    accessToken,
    body: JSON.stringify({
      message: withZoneRefs(message, zones),
      language,
      history: history.slice(-HISTORY_SENT).map(({ role, text }) => ({ role, text: withZoneRefs(text, zones).slice(0, 1000) })),
      farm,
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]),
  });
}

/** Used only when the AI cannot be reached, so that opening pages by voice still works. */
const SIMPLE_COMMANDS: Array<[PageName, string[]]> = [
  ['register_farm', ['register', 'new farm', 'पंजीकृत', 'नोंदणी', 'नया खेत', 'नवीन शेत']],
  ['crop_doctor', ['doctor', 'leaf', 'disease', 'pest', 'डॉक्टर', 'पत्ती', 'पान', 'रोग', 'कीट', 'कीड']],
  ['harvest', ['mandi', 'price', 'harvest', 'मंडी', 'बाजारभाव', 'भाव']],
  ['expenses', ['finance', 'expense', 'money', 'profit', 'खर्च', 'कमाई', 'उत्पन्न']],
  ['weather', ['weather', 'rain', 'मौसम', 'बारिश', 'हवामान', 'पाऊस']],
  ['my_farms', ['map', 'satellite', 'मैप', 'नक्शा', 'नकाशा', 'सॅटेलाइट']],
  ['settings', ['sensor', 'setting', 'सेंसर', 'सेन्सर', 'सेटिंग']],
  ['crops', ['crop', 'stage', 'फसल', 'पिक', 'पीक']],
];

export function simpleCommand(text: string): PageName | null {
  const query = text.toLowerCase();
  return SIMPLE_COMMANDS.find(([, words]) => words.some((word) => query.includes(word)))?.[0] ?? null;
}

// ---- Speaking -------------------------------------------------------------------------------

export const SPEECH_LANG: Record<LangCode, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };

type VoiceInfo = Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>;

/** Best installed voice. Marathi falls back to Hindi, which reads the same script. */
export function pickVoice<T extends VoiceInfo>(voices: T[], lang: LangCode): T | null {
  const code = (voice: T) => voice.lang.replace('_', '-').toLowerCase();
  const natural = (voice: T) => (/natural|enhanced|premium|google/i.test(voice.name) ? 1 : 0);
  for (const wanted of lang === 'mr' ? ['mr-in', 'mr', 'hi-in', 'hi'] : [SPEECH_LANG[lang].toLowerCase(), lang]) {
    const matches = voices.filter((voice) => code(voice).startsWith(wanted));
    if (matches.length > 0) return matches.sort((a, b) => natural(b) - natural(a))[0];
  }
  return null;
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Reads the text aloud. `onDone` runs once, also when speaking fails; returns a function that stops it. */
export function speak(text: string, lang: LangCode, onDone: () => void): () => void {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onDone();
  };
  const voice = canSpeak() ? pickVoice(window.speechSynthesis.getVoices(), lang) : null;
  // Without a Hindi or Marathi voice the browser would read the text as silence or noise.
  if (!canSpeak() || (!voice && lang !== 'en')) {
    finish();
    return () => undefined;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang ?? SPEECH_LANG[lang];
  utterance.voice = voice;
  utterance.onend = finish;
  utterance.onerror = finish;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return () => {
    finished = true;
    window.speechSynthesis.cancel();
  };
}

// ---- Listening ------------------------------------------------------------------------------

export type ListenProblem = 'unsupported' | 'blocked' | 'silent' | 'offline' | 'failed';

interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

const PROBLEM_OF: Record<string, ListenProblem> = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'blocked',
  'no-speech': 'silent',
  network: 'offline',
};

/** Listens to one sentence. Ends with exactly one call of `onText` or `onProblem`, unless it is stopped. */
export function listen(
  lang: LangCode,
  on: { partial: (text: string) => void; text: (text: string) => void; problem: (problem: ListenProblem) => void }
): () => void {
  const win = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Engine = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  if (!Engine) {
    on.problem('unsupported');
    return () => undefined;
  }
  const engine = new Engine();
  let finished = false;
  let heard = '';
  const finish = (report: () => void) => {
    if (finished) return;
    finished = true;
    report();
  };
  engine.lang = SPEECH_LANG[lang];
  engine.interimResults = true;
  engine.maxAlternatives = 1;
  engine.onresult = (event) => {
    if (finished) return;
    const parts = Array.from(event.results);
    heard = parts.map((part) => part[0]?.transcript ?? '').join('').trim();
    on.partial(heard);
    if (heard && parts.every((part) => part.isFinal)) finish(() => on.text(heard));
  };
  engine.onerror = (event) => finish(() => on.problem(PROBLEM_OF[event.error] ?? 'failed'));
  // Some browsers stop without marking the last words as final.
  engine.onend = () => finish(() => (heard ? on.text(heard) : on.problem('silent')));
  try {
    engine.start();
  } catch {
    finish(() => on.problem('failed'));
  }
  return () => {
    finished = true;
    engine.abort();
  };
}

import { API_BASE, apiRequest, type ApiResponse } from '@/lib/apiClient';
import type { FarmSnapshot, ZoneNames } from '@/lib/farmAgents';

import { languageInfo, type LangCode } from '@/lib/languages';
import { recordSentence } from '@/lib/recorder';

export type { LangCode };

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

type VoiceInfo = Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>;

/** Best voice installed on this device for exactly this language, or null. */
export function pickVoice<T extends VoiceInfo>(voices: T[], lang: LangCode): T | null {
  const code = (voice: T) => voice.lang.replace('_', '-').toLowerCase();
  const natural = (voice: T) => (/natural|enhanced|premium|google/i.test(voice.name) ? 1 : 0);
  const matches = voices.filter((voice) => code(voice).split('-')[0] === lang);
  const indian = matches.filter((voice) => code(voice).endsWith('-in'));
  return [...(indian.length > 0 ? indian : matches)].sort((a, b) => natural(b) - natural(a))[0] ?? null;
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** The cloud needs 5 to 10 seconds; after this the device voice takes over. */
const CLOUD_VOICE_TIMEOUT_MS = 28_000;

async function fetchCloudVoice(text: string, language: LangCode, accessToken: string | undefined, signal: AbortSignal): Promise<Blob | null> {
  try {
    const res = await fetch(`${API_BASE}/speech/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({ language, text }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(CLOUD_VOICE_TIMEOUT_MS)]),
    });
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

let player: HTMLAudioElement | null = null;

/**
 * iPhones only play sound that starts from a tap, and the cloud voice arrives seconds later.
 * Playing silence during the tap unlocks this one player for the rest of the visit.
 */
export function unlockAudio() {
  if (player || typeof Audio === 'undefined') return;
  player = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=');
  void player.play()?.catch(() => undefined);
}

/**
 * Reads the text aloud: with the device's own voice for the language when it has one, because that
 * starts at once and is free, otherwise with the cloud voice. If the cloud fails, a device voice
 * that reads the same script takes over. `onDone` runs once and says whether anything was heard.
 *
 * `onStart` runs when the sound begins; the cloud voice needs some seconds to get there.
 * `cloudText` is what may leave the device: the same text without the farmer's own zone names.
 */
export function speak(
  text: string,
  lang: LangCode,
  onDone: (spoken: boolean) => void,
  { cloudText = text, accessToken, onStart }: { cloudText?: string; accessToken?: string; onStart?: () => void } = {}
): () => void {
  let finished = false;
  const request = new AbortController();
  let release = () => undefined as void;
  const finish = (spoken: boolean) => {
    if (finished) return;
    finished = true;
    release();
    onDone(spoken);
  };
  const deviceVoice = (code: LangCode) => (canSpeak() ? pickVoice(window.speechSynthesis.getVoices(), code) : null);

  const speakOnDevice = (voice: SpeechSynthesisVoice | null, locale: string) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice?.lang ?? locale;
    utterance.voice = voice;
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    onStart?.();
  };

  const speakFromCloud = async () => {
    const sound = await fetchCloudVoice(cloudText, lang, accessToken, request.signal);
    if (finished) return;
    if (sound) {
      const url = URL.createObjectURL(sound);
      const audio = player ?? new Audio();
      release = () => {
        audio.pause();
        audio.onended = null;
        audio.onerror = null;
        URL.revokeObjectURL(url);
      };
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      audio.src = url;
      try {
        await audio.play();
        onStart?.();
        return;
      } catch {
        if (finished) return;
        release();
        release = () => undefined;
      }
    }
    const { standIn, locale } = languageInfo(lang);
    const voice = standIn ? deviceVoice(standIn as LangCode) : null;
    // Any other voice would read the text as silence or noise.
    if (voice) speakOnDevice(voice, locale);
    else finish(false);
  };

  const own = deviceVoice(lang);
  if (own || (lang === 'en' && canSpeak())) speakOnDevice(own, languageInfo(lang).locale);
  else void speakFromCloud();

  return () => {
    finished = true;
    request.abort();
    release();
    if (canSpeak()) window.speechSynthesis.cancel();
  };
}

// ---- Listening ------------------------------------------------------------------------------

export type ListenProblem = 'unsupported' | 'blocked' | 'silent' | 'offline' | 'failed' | 'login' | 'limit';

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

interface ListenHandlers {
  partial: (text: string) => void;
  text: (text: string) => void;
  problem: (problem: ListenProblem) => void;
  /** The sentence was recorded and is being turned into text. */
  processing?: () => void;
}

const TRANSCRIBE_TIMEOUT_MS = 28_000;

/** For languages, or browsers, without speech recognition: records the sentence and lets Gemini write it down. */
function listenWithCloud(lang: LangCode, on: ListenHandlers, accessToken: string | undefined): () => void {
  const stop = new AbortController();
  void (async () => {
    const recording = await recordSentence(stop.signal);
    if (stop.signal.aborted) return;
    if ('problem' in recording) return on.problem(recording.problem);
    on.processing?.();
    const res = await apiRequest<{ text: string }>('/speech/transcribe', {
      method: 'POST',
      accessToken,
      body: JSON.stringify({ language: lang, audio: recording.wavBase64 }),
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS)]),
    });
    if (stop.signal.aborted) return;
    const code = res.error?.code ?? '';
    if (res.success && res.data) return res.data.text ? on.text(res.data.text) : on.problem('silent');
    if (code === 'UNAUTHORIZED' || code === 'INVALID_TOKEN') return on.problem('login');
    return on.problem(code === 'DAILY_LIMIT' ? 'limit' : 'offline');
  })();
  return () => stop.abort();
}

/** Listens to one sentence. Ends with exactly one call of `text` or `problem`, unless it is stopped. */
export function listen(lang: LangCode, on: ListenHandlers, accessToken?: string): () => void {
  const win = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Engine = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  const { browserListens, locale } = languageInfo(lang);
  if (!Engine || !browserListens) return listenWithCloud(lang, on, accessToken);
  let stopCloud: (() => void) | null = null;
  const engine = new Engine();
  let finished = false;
  let heard = '';
  const finish = (report: () => void) => {
    if (finished) return;
    finished = true;
    report();
  };
  engine.lang = locale;
  engine.interimResults = true;
  engine.maxAlternatives = 1;
  engine.onresult = (event) => {
    if (finished) return;
    const parts = Array.from(event.results);
    heard = parts.map((part) => part[0]?.transcript ?? '').join('').trim();
    on.partial(heard);
    if (heard && parts.every((part) => part.isFinal)) finish(() => on.text(heard));
  };
  engine.onerror = (event) =>
    finish(() => {
      // This browser has speech recognition, but not for this language.
      if (event.error === 'language-not-supported') stopCloud = listenWithCloud(lang, on, accessToken);
      else on.problem(PROBLEM_OF[event.error] ?? 'failed');
    });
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
    stopCloud?.();
  };
}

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

const ZONE_WORD: Record<LangCode, string> = { en: 'Zone', hi: 'ज़ोन', mr: 'झोन' };
/** The voice reads a single "1" in Hindi like the letter A. A farm has at most 12 zones. */
const NUMBER_WORDS: Partial<Record<LangCode, string[]>> = {
  hi: ['एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह'],
  mr: ['एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ', 'दहा', 'अकरा', 'बारा'],
};

/** "Z1" is only for the AI. The voice says "Zone 1", still without the farmer's own name for it. */
export const sayZoneRefs = (text: string, lang: LangCode): string => 
  text.replace(/\bZ(\d+)\b/g, (_ref, number: string) => `${ZONE_WORD[lang]} ${NUMBER_WORDS[lang]?.[Number(number) - 1] ?? number}`);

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

/** The cloud voice starts within 2 seconds. When it has not started by then, the device voice takes over. */
const CLOUD_START_TIMEOUT_MS = 14_000;
/** Must match SPEECH_RATE on the server. */
const CLOUD_RATE = 24_000;
/** Sound collected before playing, so that a short stop of the internet is not heard. */
const HEAD_START_S = 0.25;
const MIN_PIECE_BYTES = CLOUD_RATE * 2 * 0.1;

let player: AudioContext | null = null;

/**
 * Browsers only play sound that a tap has allowed, and the cloud voice arrives a moment later.
 * Starting the player during the tap allows it for the rest of the visit.
 */
export function unlockAudio() {
  if (typeof AudioContext === 'undefined') return;
  // Without this, an iPhone in silent mode shows "speaking" but stays quiet.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
  // The same rate as the voice: otherwise each piece is converted by itself and the joints click.
  player ??= new AudioContext({ sampleRate: CLOUD_RATE });
  if (player.state !== 'running') void player.resume().catch(() => undefined);
}

function toSamples(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 0x8000;
  return samples;
}

/** Plays the cloud voice while it arrives. Returns whether anything was heard. */
async function playCloudVoice(
  text: string,
  language: LangCode,
  accessToken: string | undefined,
  signal: AbortSignal,
  onStart: () => void
): Promise<boolean> {
  unlockAudio();
  const context = player;
  if (!context) return false;
  const tooSlow = new AbortController();
  const timer = setTimeout(() => tooSlow.abort(), CLOUD_START_TIMEOUT_MS);
  const playing = new Set<AudioBufferSourceNode>();
  let playUntil = 0;
  let started = false;
  const stopSound = () => playing.forEach((source) => source.stop());
  signal.addEventListener('abort', stopSound, { once: true });

  const play = (bytes: Uint8Array) => {
    const samples = toSamples(bytes);
    const buffer = context.createBuffer(1, samples.length, CLOUD_RATE);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => playing.delete(source);
    playing.add(source);
    // After a gap in the internet the next piece starts a little later instead of in the past.
    if (playUntil < context.currentTime) playUntil = context.currentTime + HEAD_START_S;
    source.start(playUntil);
    playUntil += buffer.duration;
    if (!started) {
      started = true;
      clearTimeout(timer);
      onStart();
    }
  };

  try {
    const res = await fetch(`${API_BASE}/speech/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({ language, text }),
      signal: AbortSignal.any([signal, tooSlow.signal]),
    });
    if (!res.ok || !res.body || context.state !== 'running') {
      void res.body?.cancel().catch(() => undefined);
      return false;
    }
    const reader = res.body.getReader();
    let waiting = new Uint8Array(0);
    for (;;) {
      const { done, value } = await reader.read();
      if (value) {
        const joined = new Uint8Array(waiting.length + value.length);
        joined.set(waiting);
        joined.set(value, waiting.length);
        waiting = joined;
      }
      // A piece may end in the middle of a sample, which has two bytes.
      const whole = waiting.length - (waiting.length % 2);
      if (whole > 0 && (done || whole >= MIN_PIECE_BYTES)) {
        play(waiting.subarray(0, whole));
        waiting = waiting.slice(whole);
      }
      if (done) break;
    }
  } catch {
    // Before the start the device voice takes over. After it, the farmer hears what has arrived.
  } finally {
    clearTimeout(timer);
  }
  while (playing.size > 0 && !signal.aborted) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  signal.removeEventListener('abort', stopSound);
  return started;
}

/**
 * Reads the text aloud with the natural cloud voice. When the cloud refuses or fails, a voice of
 * the device that reads the same script takes over. `onDone` runs once and says whether anything was heard.
 *
 * `onStart` runs when the sound begins.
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
  const finish = (spoken: boolean) => {
    if (finished) return;
    finished = true;
    onDone(spoken);
  };
  const deviceVoice = (code: LangCode) => (canSpeak() ? pickVoice(window.speechSynthesis.getVoices(), code) : null);

  const speakOnDevice = () => {
    const { standIn, locale } = languageInfo(lang);
    const voice = deviceVoice(lang) ?? (standIn ? deviceVoice(standIn as LangCode) : null);
    // Any other voice would read Hindi or Marathi as silence or noise.
    if (!voice && !(lang === 'en' && canSpeak())) return finish(false);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice?.lang ?? locale;
    utterance.voice = voice;
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    onStart?.();
  };

  // Also without a login: a server on the farmer's own computer answers then, others refuse at once.
  void playCloudVoice(cloudText, lang, accessToken, request.signal, () => onStart?.())
    .catch(() => false)
    .then((heard) => {
      if (finished) return;
      if (heard) finish(true);
      else speakOnDevice();
    });

  return () => {
    finished = true;
    request.abort();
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

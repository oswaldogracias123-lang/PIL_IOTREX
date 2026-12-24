import { GoogleGenAI, Modality } from '@google/genai';
import { isInKnownScripts, languageForAi, languageInfo, type LangCode } from '../../lib/languages.js';
import { toModelError, ModelError } from '../agents/model.js';

export interface SpeechEngine {
  /**
   * Resolves when the voice has started, with the sound as it is being made: 16-bit mono PCM at SPEECH_RATE.
   * So a failure to start is always an error and never half an answer.
   */
  speak(text: string, language: LangCode, signal: AbortSignal): Promise<AsyncIterable<Buffer>>;
  /** Returns the spoken words, or an empty string when nobody spoke. */
  transcribe(wavBase64: string, language: LangCode, signal: AbortSignal): Promise<string>;
}

export const SPEECH_RATE = 24_000;
/** Google's "warm" voice. */
const VOICE = 'Sulafat';
/** Has its own quota and starts sooner, so it takes over when the better voice cannot answer. */
const BACKUP_SPEECH_MODEL = 'gemini-3.8-flash-lite-tts';
/** The voice normally starts within 2 seconds. */
const START_TIMEOUT_MS = 6_000;
const SILENCE = 'NO_SPEECH';

export function createGeminiSpeech(apiKey: string, speechModel: string, listenModel: string): SpeechEngine {
  const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta', retryOptions: { attempts: 2 } } });
  // Asking the backup is quicker than asking the same busy model again.
  const speechClient = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta', retryOptions: { attempts: 1 } } });
  const speechModels = [...new Set([speechModel, BACKUP_SPEECH_MODEL])];

  const startSpeech = async (model: string, text: string, language: LangCode, signal: AbortSignal): Promise<AsyncIterable<Buffer>> => {
    const tooSlow = new AbortController();
    const timer = setTimeout(() => tooSlow.abort(), START_TIMEOUT_MS);
    try {
      const response = await speechClient.models.generateContentStream({
        model,
        // Only the text itself: with an instruction in front these models speak far too slowly.
        contents: [{ role: 'user', parts: [{ text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { languageCode: languageInfo(language).locale, voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
          abortSignal: AbortSignal.any([signal, tooSlow.signal]),
        },
      });
      const sound = (async function* () {
        for await (const chunk of response) {
          for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
            if (part.inlineData?.data) yield Buffer.from(part.inlineData.data, 'base64');
          }
        }
      })();
      const first = await sound.next();
      if (first.done) throw new ModelError('BAD_REPLY', 'Gemini returned no audio.');
      return (async function* () {
        yield first.value;
        yield* sound;
      })();
    } finally {
      clearTimeout(timer);
    }
  };

  const guarded = async <T>(what: string, signal: AbortSignal, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof ModelError) throw err;
      console.error(`[IOTREX speech] ${what} failed:`, err instanceof Error ? err.message : err);
      throw toModelError(err);
    }
  };

  return {
    speak: (text, language, signal) =>
      guarded('Speaking', signal, async () => {
        let problem: unknown;
        for (const model of speechModels) {
          try {
            return await startSpeech(model, text, language, signal);
          } catch (err) {
            signal.throwIfAborted();
            console.warn(`[IOTREX speech] ${model} did not start:`, err instanceof Error ? err.message.slice(0, 200) : err);
            problem = err;
          }
        }
        throw problem;
      }),

    transcribe: (wavBase64, language, signal) =>
      guarded('Transcribing', signal, async () => {
        const response = await client.models.generateContent({
          model: listenModel,
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
                {
                  text: `Transcribe this. The speaker is an Indian farmer speaking ${languageForAi(language)}. Write exactly the words said, only in that script. If the speaker clearly uses another Indian language or English, write that language in its own script. Never translate, answer or add anything. If nobody speaks, write only ${SILENCE}.`,
                },
              ],
            },
          ],
          config: { maxOutputTokens: 2048, abortSignal: signal },
        });
        const text = (response.text ?? '').trim();
        // The model sometimes writes nonsense in an unrelated script. Asking again is better than answering that.
        return text.includes(SILENCE) || !isInKnownScripts(text) ? '' : text.slice(0, 500);
      }),
  };
}

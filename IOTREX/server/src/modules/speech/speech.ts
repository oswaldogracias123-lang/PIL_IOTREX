import { GoogleGenAI } from '@google/genai';
import { isInKnownScripts, languageForAi, languageInfo, type LangCode } from '../../lib/languages.js';
import { toModelError, ModelError } from '../agents/model.js';

export interface SpeechEngine {
  /** Returns a complete WAV file. */
  speak(text: string, language: LangCode, signal: AbortSignal): Promise<Buffer>;
  /** Returns the spoken words, or an empty string when nobody spoke. */
  transcribe(wavBase64: string, language: LangCode, signal: AbortSignal): Promise<string>;
}

const VOICE = 'Kore';
const LARGE_SPEECH_MODEL = 'gemini-3.8-flash-tts';
const SILENCE = 'NO_SPEECH';

export function createGeminiSpeech(apiKey: string, speechModel: string, listenModel: string): SpeechEngine {
  // The Gemini speech models exist only in v1beta.
  const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta', retryOptions: { attempts: 2 } } });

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
        // The model finds the language itself from the text.
        const result = await client.interactions.create(
          {
            model: languageInfo(language).needsLargeVoice ? LARGE_SPEECH_MODEL : speechModel,
            input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
            response_format: { type: 'audio' },
            generation_config: { speech_config: [{ voice: VOICE }] },
          },
          { signal }
        );
        const audio = result.output_audio?.data;
        if (!audio) throw new ModelError('BAD_REPLY', 'Gemini returned no audio.');
        return Buffer.from(audio, 'base64');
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
        // For rare languages the model sometimes writes nonsense in an unrelated script. Asking again is better than answering that.
        return text.includes(SILENCE) || !isInKnownScripts(text) ? '' : text.slice(0, 500);
      }),
  };
}

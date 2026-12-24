import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { LANG_CODES } from '../../lib/languages.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { dailyLimit } from '../../middleware/dailyLimit.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { validateBody } from '../../middleware/validate.js';
import { ModelError } from '../agents/model.js';
import { requireLogin } from '../assistant/assistant.routes.js';
import { createGeminiSpeech, SPEECH_RATE, type SpeechEngine } from './speech.js';

const TRANSCRIBE_TIMEOUT_MS = 25_000;
/** The sound is sent while it is made, and a long answer takes a while to finish. */
const SPEAK_TIMEOUT_MS = 60_000;

const speakSchema = z.object({ language: z.enum(LANG_CODES), text: z.string().trim().min(1).max(1000) });
const transcribeSchema = z.object({
  language: z.enum(LANG_CODES),
  // Every WAV file starts with "RIFF", which is UklGR in base64. 15 seconds of 16 kHz sound is about 640,000 characters.
  audio: z.string().max(1_500_000).regex(/^UklGR[A-Za-z0-9+/]+={0,2}$/, 'Must be a WAV file in base64'),
});

export function createSpeechRouter(
  engine: SpeechEngine | null = env.GEMINI_API_KEY ? createGeminiSpeech(env.GEMINI_API_KEY, env.GEMINI_TTS_MODEL, env.GEMINI_MODEL) : null
) {
  const router = Router();
  const limit = dailyLimit(env.VOICE_REQUESTS_PER_DAY, 'The daily number of cloud voice requests is used up.');

  const answer = (timeoutMs: number, run: (engine: SpeechEngine, req: Request, res: Response, signal: AbortSignal) => Promise<unknown>) =>
    asyncHandler(async (req, res) => {
      if (!engine) return sendError(req, res, 503, 'ASSISTANT_NOT_CONFIGURED', 'Set GEMINI_API_KEY in server/.env to use the cloud voice.');
      const closed = new AbortController();
      res.on('close', () => closed.abort());
      try {
        return await run(engine, req, res, AbortSignal.any([closed.signal, AbortSignal.timeout(timeoutMs)]));
      } catch (err) {
        if (closed.signal.aborted) return undefined;
        if (res.headersSent) {
          // Part of the sound is already on its way: cut the connection, so the app knows the rest is missing.
          console.error('[IOTREX speech] The voice stopped early:', err instanceof Error ? err.message : err);
          return res.destroy();
        }
        if (err instanceof ModelError) return sendError(req, res, 503, err.code, err.message);
        if (err instanceof Error && ['TimeoutError', 'AbortError'].includes(err.name)) {
          return sendError(req, res, 503, 'MODEL_UNAVAILABLE', 'Gemini took too long to answer.');
        }
        throw err;
      }
    });

  router.post(
    '/speech/speak',
    requireLogin,
    validateBody(speakSchema),
    limit,
    answer(SPEAK_TIMEOUT_MS, async (speech, req, res, signal) => {
      const sound = await speech.speak(req.body.text, req.body.language, signal);
      // X-Accel-Buffering keeps proxies from holding the sound back until it is complete.
      res.status(200).set({ 'Content-Type': `audio/L16;rate=${SPEECH_RATE};channels=1`, 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
      for await (const chunk of sound) res.write(chunk);
      return res.end();
    })
  );

  router.post(
    '/speech/transcribe',
    requireLogin,
    validateBody(transcribeSchema),
    limit,
    answer(TRANSCRIBE_TIMEOUT_MS, async (speech, req, res, signal) =>
      sendSuccess(req, res, { text: await speech.transcribe(req.body.audio, req.body.language, signal) })
    )
  );

  return router;
}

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
import { createGeminiSpeech, type SpeechEngine } from './speech.js';

const SPEECH_TIMEOUT_MS = 25_000;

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

  const answer = (run: (engine: SpeechEngine, req: Request, res: Response, signal: AbortSignal) => Promise<unknown>) =>
    asyncHandler(async (req, res) => {
      if (!engine) return sendError(req, res, 503, 'ASSISTANT_NOT_CONFIGURED', 'Set GEMINI_API_KEY in server/.env to use the cloud voice.');
      const closed = new AbortController();
      res.on('close', () => closed.abort());
      try {
        return await run(engine, req, res, AbortSignal.any([closed.signal, AbortSignal.timeout(SPEECH_TIMEOUT_MS)]));
      } catch (err) {
        if (closed.signal.aborted) return undefined;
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
    answer(async (speech, req, res, signal) => {
      const wav = await speech.speak(req.body.text, req.body.language, signal);
      return res.status(200).set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }).send(wav);
    })
  );

  router.post(
    '/speech/transcribe',
    requireLogin,
    validateBody(transcribeSchema),
    limit,
    answer(async (speech, req, res, signal) =>
      sendSuccess(req, res, { text: await speech.transcribe(req.body.audio, req.body.language, signal) })
    )
  );

  return router;
}

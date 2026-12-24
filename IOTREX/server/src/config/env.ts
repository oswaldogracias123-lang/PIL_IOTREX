import 'dotenv/config';
import { z } from 'zod';

const DEV_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';

/** An empty line such as GEMINI_MODEL= in .env means "use the default". */
const blankAsUnset = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  ALLOWED_ORIGINS: z.string().optional(),
  // Older .env files used this name.
  CORS_ORIGINS: z.string().optional(),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  AI_WORKERS_URL: z.string().optional(),
  // Older .env files used this name.
  AI_WORKER_URL: z.string().optional(),
  SENSOR_API_URL: z.string().optional().default(''),
  DATA_GOV_API_KEY: z.string().trim().optional().default(''),
  WHATSAPP_ACCESS_TOKEN: z.string().trim().optional().default(''),
  WHATSAPP_PHONE_NUMBER_ID: z.string().trim().optional().default(''),
  WHATSAPP_APP_SECRET: z.string().trim().optional().default(''),
  WHATSAPP_VERIFY_TOKEN: z.string().trim().optional().default(''),
  WHATSAPP_NUMBER: z.string().trim().optional().default(''),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.preprocess(blankAsUnset, z.string().trim().default('gemini-3.5-flash-lite')),
  GEMINI_TTS_MODEL: z.preprocess(blankAsUnset, z.string().trim().default('gemini-3.8-flash-tts')),
  AGENT_RUNS_PER_DAY: z.preprocess(blankAsUnset, z.coerce.number().int().positive().default(40)),
  ASSISTANT_QUESTIONS_PER_DAY: z.preprocess(blankAsUnset, z.coerce.number().int().positive().default(100)),
  VOICE_REQUESTS_PER_DAY: z.preprocess(blankAsUnset, z.coerce.number().int().positive().default(200)),
});

export const env = envSchema.parse(process.env);

const configuredOrigins = env.ALLOWED_ORIGINS || env.CORS_ORIGINS || '';
// The web app's port can change between .env files, so its dev origins always work outside production.
const originList = env.NODE_ENV === 'production' ? configuredOrigins : `${configuredOrigins},${DEV_ORIGINS}`;

export const allowedOrigins = Array.from(
  new Set(
    originList
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean)
  )
);

const configuredAiUrl = env.AI_WORKERS_URL || env.AI_WORKER_URL || '';
export const isAiWorkerConfigured = Boolean(configuredAiUrl);
export const aiWorkersUrl = (configuredAiUrl || 'http://localhost:8000').replace(/\/$/, '');

export const isSupabaseConfigured = Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);

import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  ApiError,
  FunctionCallingConfigMode,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentResponse,
} from '@google/genai';

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  cached_tokens: number;
  total_tokens: number;
}

export interface ModelReply {
  /** Sent back unchanged on the next turn; it can hold Gemini's thought signatures. */
  content: Content;
  toolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  usage: TokenUsage;
  /** Time of the successful request only. Waiting for a free slot is in wait_ms. */
  latency_ms: number;
  wait_ms: number;
  retries: number;
}

export interface ModelRequest {
  system: string;
  contents: Content[];
  tools: ToolDeclaration[];
  signal: AbortSignal;
}

export interface AgentModel {
  name: string;
  generate(request: ModelRequest): Promise<ModelReply>;
}

export class ModelError extends Error {
  constructor(
    readonly code: 'QUOTA_EXCEEDED' | 'KEY_REJECTED' | 'MODEL_NOT_FOUND' | 'MODEL_UNAVAILABLE' | 'BAD_REPLY',
    message: string
  ) {
    super(message);
  }
}

const REQUEST_TIMEOUT_MS = 45_000;
const MAX_RATE_LIMIT_RETRIES = 2;
/** Overload usually passes within half a minute: 2, 4, 8 and 16 seconds of waiting. */
const MAX_BUSY_RETRIES = 4;
/** The free tier counts requests per minute, so a full minute is the longest useful wait. */
const MAX_WAIT_MS = 62_000;

export function readUsage(meta: GenerateContentResponse['usageMetadata']): TokenUsage {
  const input = (meta?.promptTokenCount ?? 0) + (meta?.toolUsePromptTokenCount ?? 0);
  const output = meta?.candidatesTokenCount ?? 0;
  const thinking = meta?.thoughtsTokenCount ?? 0;
  return {
    input_tokens: input,
    output_tokens: output,
    thinking_tokens: thinking,
    cached_tokens: meta?.cachedContentTokenCount ?? 0,
    total_tokens: meta?.totalTokenCount ?? input + output + thinking,
  };
}

/** Milliseconds to wait before a retry, or null when a retry cannot help. */
export function retryDelayMs(err: unknown, attempt: number): number | null {
  if (!(err instanceof ApiError)) return null;
  if (err.status === 429) {
    if (attempt >= MAX_RATE_LIMIT_RETRIES) return null;
    // A used-up daily quota does not come back within this run.
    if (/PerDay/i.test(err.message)) return null;
    const asked = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(err.message);
    const wait = asked ? Math.ceil(Number(asked[1]) * 1000) + 500 : 5_000 * 2 ** attempt;
    return wait <= MAX_WAIT_MS ? wait : null;
  }
  if (![500, 502, 503, 504].includes(err.status) || attempt >= MAX_BUSY_RETRIES) return null;
  // The random part keeps agents that failed together from all retrying at the same moment.
  return 2_000 * 2 ** attempt + Math.round(Math.random() * 1_000);
}

export function toModelError(err: unknown): ModelError {
  if (err instanceof ApiError) {
    if (err.status === 429) {
      return new ModelError('QUOTA_EXCEEDED', 'The Gemini limit for this project is used up. Try again later.');
    }
    if (err.status === 401 || err.status === 403 || /API key/i.test(err.message)) {
      return new ModelError('KEY_REJECTED', 'Gemini rejected the API key set on the server.');
    }
    if (err.status === 404) {
      return new ModelError('MODEL_NOT_FOUND', 'The Gemini model set in GEMINI_MODEL is not available to this key.');
    }
  }
  return new ModelError('MODEL_UNAVAILABLE', 'Gemini could not be reached or did not answer.');
}

export function createGeminiModel(apiKey: string, name: string): AgentModel {
  // Retries are done here so that each one shows up in the trace.
  const client = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });

  return {
    name,
    async generate({ system, contents, tools, signal }) {
      let waited = 0;
      for (let attempt = 0; ; attempt++) {
        const started = performance.now();
        let response: GenerateContentResponse;
        try {
          response = await client.models.generateContent({
            model: name,
            contents,
            config: {
              systemInstruction: system,
              maxOutputTokens: 8192,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [
                {
                  functionDeclarations: tools.map((t) => ({
                    name: t.name,
                    description: t.description,
                    parametersJsonSchema: t.parameters,
                  })),
                },
              ],
              // Every turn must be a tool call; agents finish by calling their submit tool.
              toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.ANY } },
              abortSignal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
            },
          });
        } catch (err) {
          signal.throwIfAborted();
          const delay = retryDelayMs(err, attempt);
          if (delay === null) {
            console.error('[IOTREX agents] Gemini request failed:', err instanceof Error ? err.message : err);
            throw toModelError(err);
          }
          await sleep(delay, undefined, { signal });
          waited += performance.now() - started;
          continue;
        }

        return {
          content: response.candidates?.[0]?.content ?? { role: 'model', parts: [] },
          toolCalls: (response.functionCalls ?? []).flatMap((c) =>
            c.name ? [{ id: c.id, name: c.name, args: c.args ?? {} }] : []
          ),
          usage: readUsage(response.usageMetadata),
          latency_ms: Math.round(performance.now() - started),
          wait_ms: Math.round(waited),
          retries: attempt,
        };
      }
    },
  };
}

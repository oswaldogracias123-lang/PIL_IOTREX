import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { isInScriptOf, languageForAi, type LangCode } from '../../lib/languages.js';
import { ModelError, type AgentModel, type ToolDeclaration } from '../agents/model.js';
import { nextBatch } from './batch.js';
import { UI_TEXT } from './uiText.js';

const KNOWN = new Set(UI_TEXT);
export const isAppText = (text: string) => KNOWN.has(text);

/** Leaves room in Gemini's per-minute limit for the voice assistant, which uses the same key. */
const GAP_BETWEEN_REQUESTS_MS = 4_000;
const REQUEST_TIMEOUT_MS = 40_000;

const SUBMIT: ToolDeclaration = {
  name: 'submit_translations',
  description: 'Hand in the translation of every text.',
  parameters: {
    type: 'object',
    properties: {
      translations: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'integer' }, text: { type: 'string' } },
          required: ['id', 'text'],
        },
      },
    },
    required: ['translations'],
  },
};
const answerSchema = z.object({ translations: z.array(z.object({ id: z.number().int(), text: z.string() })) });

const placeholders = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();

/** Refuses a translation that lost a value such as {0}, is in a wrong script, or repeats the English in brackets. */
export function isUsable(source: string, translation: string, language: LangCode): boolean {
  return (
    translation.trim().length > 0 &&
    translation.length <= source.length * 5 + 60 &&
    placeholders(source) === placeholders(translation) &&
    isInScriptOf(translation, language) &&
    // English added in brackets, such as "பண்ணை (Farm)".
    (source.includes('(') || !/\(\p{Script=Latin}{3,}/u.test(translation))
  );
}

async function translateBatch(texts: string[], language: LangCode, model: AgentModel, signal: AbortSignal): Promise<Record<string, string>> {
  const reply = await model.generate({
    system: `You translate the screen texts of IOTREX, a farm app for farmers in India, from English into ${languageForAi(language)}.
- Use short, everyday words a farmer knows. Keep the common English farming or app word, written in the target script, when farmers use it.
- Keep {0}, {1} and so on exactly as they are, and put them where the grammar needs them.
- Keep IOTREX, IOGREEN, AI, GPS, NDVI, pH, units, numbers, symbols and arrows.
- Write the real language, not a bigger language related to it. Never repeat the English in brackets.
- A text can be a part of a sentence, a button or a heading. Translate only what is there and add nothing.
- Translate "field" as the land where crops grow, and "zone" as a part of a farm. "Watch" means keep an eye on the crop. "Mandi" is the wholesale market.`,
    contents: [{ role: 'user', parts: [{ text: JSON.stringify(texts.map((text, id) => ({ id, text }))) }] }],
    tools: [SUBMIT],
    signal,
  });
  const parsed = answerSchema.safeParse(reply.toolCalls.find((c) => c.name === SUBMIT.name)?.args);
  if (!parsed.success) throw new ModelError('BAD_REPLY', 'The AI did not hand in usable translations.');
  const result: Record<string, string> = {};
  for (const { id, text } of parsed.data.translations) {
    const source = texts[id];
    if (source !== undefined && isUsable(source, text, language)) result[source] = text.trim();
  }
  return result;
}

/**
 * Translates app texts once and keeps them in one JSON file per language, so that the next farmer
 * gets them at once and without using the Gemini quota.
 */
export class Translator {
  private readonly saved = new Map<LangCode, Promise<Record<string, string>>>();
  /** Texts being translated now, so two farmers opening one page do not pay twice. */
  private readonly running = new Map<string, Promise<Record<string, string>>>();
  private writing: Promise<void> = Promise.resolve();
  /** Requests to Gemini wait here for each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly model: AgentModel | null,
    private readonly folder: string,
    /** Asked before every request to Gemini. */
    private readonly mayAsk: () => boolean = () => true,
    private readonly gapMs = GAP_BETWEEN_REQUESTS_MS
  ) {}

  private load(language: LangCode): Promise<Record<string, string>> {
    let texts = this.saved.get(language);
    if (!texts) {
      texts = readFile(path.join(this.folder, `${language}.json`), 'utf8')
        .then((json) => z.record(z.string()).parse(JSON.parse(json)))
        .catch((err: NodeJS.ErrnoException) => {
          if (err.code !== 'ENOENT') console.error(`[IOTREX translate] ${language}.json cannot be read:`, err.message);
          return {};
        });
      this.saved.set(language, texts);
    }
    return texts;
  }

  private save(language: LangCode, texts: Record<string, string>) {
    const sorted = Object.fromEntries(Object.entries(texts).sort(([a], [b]) => (a < b ? -1 : 1)));
    // One write at a time, so that files are never half written over each other.
    this.writing = this.writing
      .then(() => mkdir(this.folder, { recursive: true }))
      .then(() => writeFile(path.join(this.folder, `${language}.json`), `${JSON.stringify(sorted, null, 2)}\n`))
      .catch((err: Error) => console.error('[IOTREX translate] Could not save translations:', err.message));
    return this.writing;
  }

  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run);
    this.queue = result.then(() => undefined, () => undefined).then(() => sleep(this.gapMs));
    return result;
  }

  /** Returns what could be translated. `error` tells why some texts are missing. */
  async translate(texts: string[], language: LangCode): Promise<{ texts: Record<string, string>; error: ModelError | null }> {
    const saved = await this.load(language);
    const wanted = [...new Set(texts)].filter(isAppText);
    const missing = wanted.filter((text) => !(text in saved));
    const key = (text: string) => `${language}|${text}`;
    const jobs = new Set(missing.flatMap((text) => this.running.get(key(text)) ?? []));
    const fresh = missing.filter((text) => !this.running.has(key(text)));
    let error: ModelError | null = null;

    for (let rest = fresh; rest.length > 0; ) {
      if (!this.model) {
        error = new ModelError('MODEL_UNAVAILABLE', 'Set GEMINI_API_KEY in server/.env to translate new texts.');
        break;
      }
      if (!this.mayAsk()) {
        error = new ModelError('QUOTA_EXCEEDED', 'The daily number of translation requests is used up.');
        break;
      }
      const batch = nextBatch(rest);
      rest = rest.slice(batch.length);
      const model = this.model;
      const job = this.inTurn(() => translateBatch(batch, language, model, AbortSignal.timeout(REQUEST_TIMEOUT_MS)))
        .then(async (result) => {
          Object.assign(saved, result);
          await this.save(language, saved);
          return result;
        })
        .finally(() => batch.forEach((text) => this.running.delete(key(text))));
      batch.forEach((text) => this.running.set(key(text), job));
      jobs.add(job);
    }

    for (const outcome of await Promise.allSettled(jobs)) {
      if (outcome.status === 'rejected') {
        error = outcome.reason instanceof ModelError ? outcome.reason : new ModelError('MODEL_UNAVAILABLE', 'Gemini took too long to answer.');
      }
    }
    return { texts: Object.fromEntries(wanted.filter((text) => text in saved).map((text) => [text, saved[text]])), error };
  }
}

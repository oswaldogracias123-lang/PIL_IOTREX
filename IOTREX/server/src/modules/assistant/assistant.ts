import { z } from 'zod';
import { LANG_CODES, languageForAi, type LangCode } from '../../lib/languages.js';
import { askFor, HOUSE_RULES } from '../agents/agents.js';
import type { AgentModel, ToolDeclaration } from '../agents/model.js';
import { farmSnapshotSchema, type FarmSnapshot } from '../agents/schemas.js';
import { farmTools } from '../agents/tools.js';
import { RunTrace } from '../agents/trace.js';

/** Pages the assistant can open. The web app maps each name to an address. */
export const PAGES = {
  my_farms: 'satellite map, farm boundary, zones and heat or vegetation colours',
  register_farm: 'add a new farm',
  crop_doctor: 'check a leaf photo for disease or pests',
  ai_agents: 'full farm check by the team of AI agents',
  soil: 'soil lab reports',
  weather: 'detailed weather forecast',
  crops: 'crop cycles and growth stages',
  expenses: 'expense records',
  harvest: 'harvests, sales and mandi prices',
  reports: 'history, field activities and watering logs',
  notifications: 'alerts',
  settings: 'language, units and sensors',
} as const;
const PAGE_NAMES = Object.keys(PAGES) as [keyof typeof PAGES, ...Array<keyof typeof PAGES>];
const language = z.enum(LANG_CODES);

export const askSchema = z.object({
  message: z.string().trim().min(1).max(500),
  language: language.default('en'),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(1000) })).max(8).default([]),
  farm: farmSnapshotSchema.nullable().default(null),
});
export type AskRequest = z.infer<typeof askSchema>;

const answerSchema = z.object({
  reply: z.string().trim().min(1).max(900),
  language,
  open_page: z.enum(PAGE_NAMES).nullish(),
});
export interface AssistantAnswer {
  reply: string;
  language: LangCode;
  open_page: keyof typeof PAGES | null;
}

const ANSWER: ToolDeclaration = {
  name: 'answer_farmer',
  description: 'Give the farmer your answer. Call it once, after reading the data you need.',
  parameters: {
    type: 'object',
    properties: {
      reply: { type: 'string', description: 'What you say. It is read aloud.' },
      language: { type: 'string', enum: LANG_CODES, description: 'Language of the reply' },
      open_page: { type: 'string', enum: PAGE_NAMES, description: 'Only when the farmer asked for a page or accepted your offer to open one' },
    },
    required: ['reply', 'language'],
  },
};

const SYSTEM = `You are IOTREX, a friendly voice assistant for a farmer in India.
${HOUSE_RULES}
- Your reply is spoken aloud. Use 1 to 3 short sentences, no lists, no symbols and no markdown. Say units as words, but write every number in digits exactly as in the data, such as 23250: spelled-out numbers came out wrong. Your own verbs are feminine (मैं बता सकती हूँ). Tell the farmer what to do with the polite form (पानी दें, रुकें), never with सकती हैं. Translate crop names.
- Answer the question first. Read the farm data with your tools before you say anything about this farm.
- Before any watering advice, read the watering decisions and keep to them. First name every zone to water now with its minutes, then the ones that can wait and why.
- Say the date when you give a mandi price, and say when data is missing or old.
- Never name a chemical or a dose. For treatment, tell the farmer to ask an agronomist.
- You cannot add or change records, book watering or switch on a pump. Offer the right page instead.
- Set open_page only when the farmer asks to open, show or go somewhere, or agrees to your offer. Otherwise just offer it in words.
- Always write a zone exactly as Z1 or Z2, in every language, and never spell it out: the app replaces it with the farmer's own zone name.
- Never mention tools, runs, prompts or the word snapshot.
- For a full plan for the farm, suggest the AI agents page.
- Stay with farming and this app. Politely decline anything else.
Pages you can open:
${Object.entries(PAGES).map(([name, what]) => `- ${name}: ${what}`).join('\n')}`;

/** `channelRules` is for places other than the app, such as WhatsApp. */
export async function askAssistant(request: AskRequest, model: AgentModel, signal: AbortSignal, channelRules = ''): Promise<AssistantAnswer> {
  const { farm, history, message } = request;
  const earlier = history.map((h) => `${h.role === 'user' ? 'Farmer' : 'You'}: ${h.text}`).join('\n');
  const about = farm
    ? `Today is ${farm.today}. The selected farm has these zones: ${farm.zones.map((z) => `${z.ref} ${z.crop_name || 'no crop'}`).join(', ')}.`
    : 'No farm is registered yet, so there is no farm data. Offer to open register_farm when the farmer asks about their farm.';

  const answer = await askFor({
    actor: 'core',
    phase: 'voice',
    system: `${SYSTEM}\nThe app is set to ${languageForAi(request.language)}. Answer in that language and script, unless the farmer clearly uses another of the languages you can choose.${channelRules && `\n${channelRules}`}`,
    prompt: `${about}\n${earlier ? `Conversation so far:\n${earlier}\n` : ''}The farmer says: ${message}`,
    tools: Object.values(farmTools),
    farm: farm ?? undefined,
    submit: ANSWER,
    schema: answerSchema,
    model,
    trace: new RunTrace(() => undefined),
    signal,
  });
  return { ...answer, open_page: answer.open_page ?? null };
}

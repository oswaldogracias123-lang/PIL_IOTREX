import { z } from 'zod';
import type { LangCode } from '../../lib/languages.js';
import { AGENTS, askFor, HOUSE_RULES, languageRule, runAgent, type AgentContext } from './agents.js';
import { ModelError, type AgentModel, type ToolDeclaration } from './model.js';
import {
  AGENT_IDS,
  FIELD_TASK_TYPES,
  followUpSchema,
  planSchema,
  reportSchema,
  type AgentId,
  type FarmSnapshot,
  type Finding,
  type Plan,
  type ProposedAction,
  type Report,
  type RunRequest,
} from './schemas.js';
import { decideWatering, forgottenWatering, HEAVY_RAIN_MM } from './tools.js';
import { RunTrace, type ActionResult, type FinalReport, type RunEvent } from './trace.js';

const strings = { type: 'array', items: { type: 'string' } };

const SUBMIT_PLAN: ToolDeclaration = {
  name: 'submit_plan',
  description: 'Choose the agents and give each one a specific task in one sentence.',
  parameters: {
    type: 'object',
    properties: {
      goal: { type: 'string', description: 'One short sentence' },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: { agent: { type: 'string', enum: [...AGENT_IDS] }, task: { type: 'string' } },
          required: ['agent', 'task'],
        },
      },
    },
    required: ['goal', 'steps'],
  },
};

const ACTION_PARAMETERS = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'What to do, in a few words' },
    reason: { type: 'string', description: 'One sentence with the number that decides it' },
    priority: { type: 'string', enum: ['high', 'medium', 'low'] },
    kind: {
      type: 'string',
      enum: ['schedule_irrigation', 'field_task', 'advice'],
      description: 'schedule_irrigation: only for "water now" zones, with minutes. field_task: only for the jobs in task_type. advice: everything else, such as selling or cancelling a watering',
    },
    zone: { type: 'string', description: 'One zone such as Z1; leave out only for money advice' },
    date: { type: 'string', description: 'YYYY-MM-DD, from today up to 7 days ahead' },
    duration_minutes: { type: 'number' },
    task_type: { type: 'string', enum: [...FIELD_TASK_TYPES] },
  },
  required: ['title', 'reason', 'priority', 'kind', 'date'],
};

const REPORT_PROPERTIES = {
  headline: { type: 'string', description: 'One short line that answers the farmer with the single most urgent thing, where and when' },
  summary: { type: 'string', description: '2 or 3 sentences: watering first, then the other reasons with their numbers' },
  overall_risk: { type: 'string', enum: ['low', 'medium', 'high', 'unknown'] },
  conflicts_resolved: { ...strings, description: 'Only where two findings pull in different directions: what you decided and why; otherwise empty' },
  actions: { type: 'array', maxItems: 3, items: ACTION_PARAMETERS, description: 'At most 3, most urgent first' },
};
const REPORT_REQUIRED = Object.keys(REPORT_PROPERTIES);

const SUBMIT_REVIEW: ToolDeclaration = {
  name: 'submit_review',
  description: 'Either ask one agent a follow-up question, or hand in the final report. Fill in exactly one of the two.',
  parameters: {
    type: 'object',
    properties: {
      follow_up: {
        type: 'object',
        properties: { agent: { type: 'string', enum: [...AGENT_IDS] }, question: { type: 'string' } },
        required: ['agent', 'question'],
      },
      report: { type: 'object', properties: REPORT_PROPERTIES, required: REPORT_REQUIRED },
    },
  },
};

const SUBMIT_REPORT: ToolDeclaration = {
  name: 'submit_report',
  description: 'Hand in the final report.',
  parameters: { type: 'object', properties: REPORT_PROPERTIES, required: REPORT_REQUIRED },
};

const reviewSchema = z
  .object({ follow_up: followUpSchema.nullish(), report: reportSchema.nullish() })
  .refine((r) => Boolean(r.follow_up) !== Boolean(r.report), 'Fill in either follow_up or report, not both.');

const DAY_MS = 86_400_000;

/** Fills in what the AI said in words but left out of the fields, so the farmer can still approve it. */
export function completeActions(actions: ProposedAction[], farm: FarmSnapshot): ProposedAction[] {
  const decisions = decideWatering(farm);
  return actions.map((action) => {
    if (action.kind === 'advice') return action;
    const named = [...new Set(`${action.title} ${action.reason}`.match(/(?<![A-Za-z0-9])Z\d{1,2}(?!\d)/g) ?? [])];
    const zone = action.zone ?? (named.length === 1 ? named[0] : null);
    if (action.kind === 'field_task') {
      const inspects = /inspect|check|जाँच|जांच|निरीक्षण|तपास|पाहणी/i.test(action.title);
      return { ...action, zone, task_type: action.task_type ?? (inspects ? 'Crop inspection' : null) };
    }
    const planned = decisions.find((d) => d.zone === zone && d.decision === 'water_now');
    return { ...action, zone, duration_minutes: planned?.minutes ?? action.duration_minutes };
  });
}

const MAX_ACTIONS = 3;
const WATERING_TEXT: Record<LangCode, Record<'water' | 'days' | 'cancel' | 'rain', (zone: string, value: string | number, more?: string | number) => string>> = {
  en: {
    water: (zone, minutes) => `Water ${zone} for ${minutes} minutes`,
    days: (_zone, days) => `Last watered ${days} days ago.`,
    cancel: (zone, date) => `Cancel the watering of ${zone} on ${date}`,
    rain: (_zone, mm, date) => `${mm} mm of rain is forecast for ${date}.`,
  },
  hi: {
    water: (zone, minutes) => `${zone} को ${minutes} मिनट पानी दें`,
    days: (_zone, days) => `पिछली बार ${days} दिन पहले पानी दिया गया था।`,
    cancel: (zone, date) => `${zone} की ${date} की सिंचाई रद्द करें`,
    rain: (_zone, mm, date) => `${date} को ${mm} मिमी बारिश का अनुमान है।`,
  },
  mr: {
    water: (zone, minutes) => `${zone} ला ${minutes} मिनिटे पाणी द्या`,
    days: (_zone, days) => `मागच्या वेळी ${days} दिवसांपूर्वी पाणी दिले होते.`,
    cancel: (zone, date) => `${zone} चे ${date} चे पाणी देणे रद्द करा`,
    rain: (_zone, mm, date) => `${date} रोजी ${mm} मिमी पावसाचा अंदाज आहे.`,
  },
};

/** Adds waterings that Core forgot, if needed in place of its least urgent advice, and cancellations while there is room. */
export function addMissedWatering(actions: ProposedAction[], farm: FarmSnapshot, language: LangCode): ProposedAction[] {
  const say = WATERING_TEXT[language];
  const mentions = (zone: string) => new RegExp(`(?<![A-Za-z0-9])${zone}(?!\\d)`);
  const missed = decideWatering(farm).flatMap((d): ProposedAction[] => {
    if (d.decision === 'water_now' && d.minutes && !actions.some((a) => a.kind === 'schedule_irrigation' && a.zone === d.zone)) {
      return [{ title: say.water(d.zone, d.minutes), reason: say.days(d.zone, d.days_since!), priority: 'medium', kind: 'schedule_irrigation', zone: d.zone, date: farm.today, duration_minutes: d.minutes }];
    }
    if (d.decision === 'skip_scheduled' && !actions.some((a) => a.kind === 'advice' && mentions(d.zone).test(`${a.zone ?? ''} ${a.title}`))) {
      return [{ title: say.cancel(d.zone, d.scheduled_on!), reason: say.rain(d.zone, d.heavy_rain!.mm, d.heavy_rain!.date), priority: 'medium', kind: 'advice', zone: d.zone, date: d.scheduled_on }];
    }
    return [];
  });
  const kept = byPriority(actions);
  for (const watering of missed.filter((a) => a.kind === 'schedule_irrigation')) {
    if (kept.length >= MAX_ACTIONS) {
      const weakest = kept.map((a) => a.kind).lastIndexOf('advice');
      if (weakest === -1) break;
      kept.splice(weakest, 1);
    }
    kept.push(watering);
  }
  return [...kept, ...missed.filter((a) => a.kind === 'advice')].slice(0, MAX_ACTIONS);
}

/** Fixed rules that no agent can talk its way around. The farmer still approves what is left. */
export function applySafetyRules(actions: ProposedAction[], farm: FarmSnapshot): ActionResult[] {
  const waiting = new Map(decideWatering(farm).flatMap((d) => (d.decision === 'wait_for_rain' ? [[d.zone, d.heavy_rain!.date] as const] : [])));
  const booked = new Set(farm.irrigations.filter((i) => i.status === 'scheduled').map((i) => `${i.zone} ${i.date}`));

  return actions.map((action) => {
    const result: ActionResult = {
      title: action.title,
      reason: action.reason,
      priority: action.priority,
      kind: action.kind,
      zone: action.zone ?? null,
      date: action.date ?? null,
      duration_minutes: null,
      task_type: null,
      safety_note: null,
    };
    if (action.kind === 'advice') return result;

    const toAdvice = (note: NonNullable<ActionResult['safety_note']>): ActionResult => ({
      ...result,
      kind: 'advice',
      safety_note: note,
    });
    const daysAhead = result.date ? (Date.parse(result.date) - Date.parse(farm.today)) / DAY_MS : -1;
    if (daysAhead < 0 || daysAhead > 7 || !farm.zones.some((z) => z.ref === result.zone)) return toAdvice('INCOMPLETE');

    if (action.kind === 'field_task') {
      return action.task_type ? { ...result, task_type: action.task_type } : toAdvice('INCOMPLETE');
    }

    const minutes = action.duration_minutes;
    if (!minutes || minutes < 0) return toAdvice('INCOMPLETE');
    const rainMm = Math.max(
      farm.weather?.daily.find((d) => d.date === result.date)?.rain_mm ?? 0,
      daysAhead <= 1 ? (farm.weather?.next_24h.rain_mm ?? 0) : 0
    );
    const waitUntil = waiting.get(result.zone!);
    if (rainMm >= HEAVY_RAIN_MM || (waitUntil && result.date! <= waitUntil)) return toAdvice('RAIN_EXPECTED');
    const slot = `${result.zone} ${result.date}`;
    if (booked.has(slot)) return toAdvice('ALREADY_SCHEDULED');
    booked.add(slot);
    return { ...result, duration_minutes: Math.min(120, Math.max(5, Math.round(minutes))) };
  });
}

function describeFindings(findings: Map<AgentId, Finding>, failed: Set<AgentId>): string {
  const done = [...findings].map(([id, f]) =>
    [
      `${AGENTS[id].name} (${id}), risk ${f.risk_level}: ${f.summary}`,
      `Advice: ${f.recommendation}`,
      f.evidence.length > 0 ? `Facts: ${f.evidence.join('; ')}` : '',
    ].filter(Boolean).join('\n')
  );
  const missing = [...failed].map((id) => `${AGENTS[id].name} (${id}): FAILED, no finding. Say that this part was not checked.`);
  return [...done, ...missing].join('\n\n');
}

type Missing = 'weather' | 'photo' | 'soil' | 'watering' | 'money';
const MISSING_TEXT: Record<LangCode, Record<Missing, string>> = {
  en: {
    weather: 'The weather forecast could not be loaded.',
    photo: 'A clear leaf photo in Crop Doctor',
    soil: 'A soil test report from the last 2 years',
    watering: 'The past waterings of',
    money: 'Your expenses and sales',
  },
  hi: {
    weather: 'मौसम का पूर्वानुमान नहीं मिल सका।',
    photo: 'क्रॉप डॉक्टर में पत्ती की साफ़ फ़ोटो',
    soil: 'पिछले 2 साल की मिट्टी जाँच रिपोर्ट',
    watering: 'पिछली सिंचाई का रिकॉर्ड:',
    money: 'आपके खर्च और बिक्री का रिकॉर्ड',
  },
  mr: {
    weather: 'हवामानाचा अंदाज मिळू शकला नाही.',
    photo: 'क्रॉप डॉक्टरमध्ये पानाचा स्पष्ट फोटो',
    soil: 'मागील 2 वर्षांतील माती परीक्षण अहवाल',
    watering: 'आधी दिलेल्या पाण्याची नोंद:',
    money: 'तुमचा खर्च आणि विक्रीची नोंद',
  },
};

/** Looked up instead of asked: the AI reported things as missing that it had just been given. */
export function missingData(farm: FarmSnapshot, agents: AgentId[], language: LangCode): string[] {
  const say = MISSING_TEXT[language];
  const asked = (...ids: AgentId[]) => ids.some((id) => agents.includes(id));
  const unlogged = decideWatering(farm).filter((d) => d.days_since === null).map((d) => d.zone);
  const soilAge = farm.soil ? (Date.parse(farm.today) - Date.parse(farm.soil.sampled_on)) / DAY_MS : Infinity;
  return [
    !farm.weather && asked('weather', 'water') && say.weather,
    asked('crop_case') && (!farm.crop_scan || farm.crop_scan.confidence < 0.6) && say.photo,
    asked('crop_case') && soilAge > 730 && say.soil,
    asked('water') && unlogged.length > 0 && `${say.watering} ${unlogged.join(', ')}`,
    asked('finance') && farm.expenses.length + farm.sales.length === 0 && say.money,
  ].filter((text): text is string => Boolean(text));
}

const RISK_ORDER = ['unknown', 'low', 'medium', 'high'] as const;

/**
 * What the farmer still gets when Core cannot write its report. Everything is advice only, because
 * nobody has checked whether the agents contradict each other.
 */
export function partialReport(findings: Map<AgentId, Finding>, notChecked: AgentId[], missing: string[]): FinalReport {
  const byRisk = [...findings].sort(([, a], [, b]) => RISK_ORDER.indexOf(b.risk_level) - RISK_ORDER.indexOf(a.risk_level));
  return {
    headline: 'Advice from each agent',
    summary: 'IOTREX Core could not finish, so this advice has not been compared for conflicts.',
    overall_risk: byRisk[0]?.[1].risk_level ?? 'unknown',
    conflicts_resolved: [],
    actions: byRisk.map(([, finding]) => ({
      title: finding.recommendation,
      reason: finding.summary,
      priority: finding.risk_level === 'unknown' ? 'low' : finding.risk_level,
      kind: 'advice',
      zone: null,
      date: null,
      duration_minutes: null,
      task_type: null,
      safety_note: null,
    })),
    missing_data: missing,
    failed_agents: notChecked,
    partial: true,
  };
}

/** A full check always needs the same work, so asking the AI to plan it would only cost tokens. */
const FULL_CHECK: Record<LangCode, { goal: string } & Record<AgentId, string>> = {
  en: {
    goal: 'Full farm check: what to do today and this week',
    weather: 'Find the weather risks for each crop this week.',
    crop_case: 'Find which zone needs attention first and what to check there.',
    water: 'Decide for each zone whether to water, and for how long.',
    finance: 'Show where the money stands and what to do with unsold harvest.',
  },
  hi: {
    goal: 'पूरे खेत की जाँच: आज और इस हफ़्ते क्या करें',
    weather: 'इस हफ़्ते हर फसल के लिए मौसम के जोखिम देखें।',
    crop_case: 'देखें कि किस ज़ोन पर पहले ध्यान देना है और वहाँ क्या जाँचना है।',
    water: 'हर ज़ोन के लिए तय करें कि पानी देना है या नहीं, और कितनी देर।',
    finance: 'पैसों की स्थिति बताएँ और बिना बिकी उपज का क्या करें।',
  },
  mr: {
    goal: 'संपूर्ण शेत तपासणी: आज आणि या आठवड्यात काय करावे',
    weather: 'या आठवड्यात प्रत्येक पिकासाठी हवामानाचे धोके शोधा.',
    crop_case: 'कोणत्या झोनकडे आधी लक्ष द्यावे आणि तिथे काय तपासावे ते शोधा.',
    water: 'प्रत्येक झोनला पाणी द्यायचे का आणि किती वेळ ते ठरवा.',
    finance: 'पैशांची स्थिती सांगा आणि न विकलेल्या मालाचे काय करावे ते सांगा.',
  },
};

export function fullCheckPlan(language: LangCode): Plan {
  const { goal, ...tasks } = FULL_CHECK[language];
  return { goal, steps: AGENT_IDS.map((agent) => ({ agent, task: tasks[agent] })) };
}

const PRIORITY_ORDER = ['high', 'medium', 'low'];
const byPriority = (actions: ProposedAction[]) =>
  [...actions].sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority));

/** Errors that would hit every agent the same way, so the run stops instead of carrying on. */
const isFatal = (err: unknown) => err instanceof ModelError && ['QUOTA_EXCEEDED', 'KEY_REJECTED', 'MODEL_NOT_FOUND'].includes(err.code);

export async function runFarmCheck(
  request: RunRequest,
  model: AgentModel,
  emit: (event: RunEvent) => void,
  signal: AbortSignal
): Promise<void> {
  const trace = new RunTrace(emit);
  const ctx: AgentContext = { farm: request.farm, language: request.language, model, trace, signal };
  const findings = new Map<AgentId, Finding>();
  const failed = new Set<AgentId>();
  let planned: AgentId[] = [];
  const core = `You are IOTREX Core, the manager of a team of farm agents in India.\n${HOUSE_RULES}\n${languageRule(request.language)}`;
  const question = request.question || 'What should I do today and this week?';

  /** Only water decisions depend on others: a humid week or a sick crop changes them, money does not. */
  const colleaguesFor = (agent: AgentId) =>
    agent === 'water'
      ? describeFindings(new Map([...findings].filter(([id]) => id === 'weather' || id === 'crop_case')), new Set())
      : '';

  const delegate = async (agent: AgentId, task: string, phase: string) => {
    emit({ type: 'agent_started', agent, task });
    try {
      const finding = await runAgent(agent, task, colleaguesFor(agent), phase, ctx);
      findings.set(agent, finding);
      failed.delete(agent);
      emit({ type: 'agent_done', agent, finding });
    } catch (err) {
      signal.throwIfAborted();
      const message = err instanceof ModelError ? err.message : 'This agent stopped because of an internal error.';
      if (!(err instanceof ModelError)) console.error(`[IOTREX agents] ${agent} failed:`, err);
      if (!findings.has(agent)) failed.add(agent);
      emit({ type: 'agent_failed', agent, message });
      if (isFatal(err)) throw err;
    }
  };

  try {
    emit({ type: 'started', model: model.name });

    const plan: Plan = request.question
      ? await askFor({
          ...ctx,
          actor: 'core',
          phase: 'plan',
          system: `You are IOTREX Core, the manager of a team of farm agents in India. Your team:
${AGENT_IDS.map((id) => `- ${id}: ${AGENTS[id].covers}`).join('\n')}
Pick as few agents as the question needs, usually one or two. Only a question about the whole farm needs all four.
${languageRule(request.language)}`,
          prompt: `Zones: ${request.farm.zones.map((z) => `${z.ref} ${z.crop_name || 'no crop'}`).join(', ')}.\nThe farmer asks: ${question}`,
          submit: SUBMIT_PLAN,
          schema: planSchema,
        })
      : fullCheckPlan(request.language);
    const steps = plan.steps.filter((s, i) => plan.steps.findIndex((other) => other.agent === s.agent) === i);
    planned = steps.map((s) => s.agent);
    emit({ type: 'plan', plan: { ...plan, steps } });

    // Water waits for the others because it depends on the weather finding.
    const settled = await Promise.allSettled(steps.filter((s) => s.agent !== 'water').map((s) => delegate(s.agent, s.task, 'work')));
    const fatal = settled.find((r) => r.status === 'rejected');
    if (fatal) throw fatal.reason;
    for (const step of steps.filter((s) => s.agent === 'water')) await delegate(step.agent, step.task, 'work');
    if (findings.size === 0) throw new ModelError('MODEL_UNAVAILABLE', 'None of the agents could finish.');

    const wateringNote = () => {
      if (!findings.has('water')) return '';
      const today = decideWatering(request.farm).filter((d) => d.decision === 'water_now');
      if (today.length === 0) return '\n- Watering is decided: no zone is watered today.';
      const zones = today.map((d) => `${d.zone}${d.minutes ? ` for ${d.minutes} minutes` : ''}`).join(' and ');
      return `\n- Watering is decided. The first sentence of your summary must say: water ${zones} today. Add it as an action too. All other zones are not watered today.`;
    };
    const reviewPrompt = (note: string) => `Today is ${request.farm.today}. The farmer asked: ${question}
Findings from your team:\n${describeFindings(findings, failed)}

${note}
- Every action must follow from a finding and be one job the farmer can do. Give zone and date for watering and field work.
- Cover the most urgent problems of different kinds; join small ones instead of repeating the same job.
- No vague advice such as "protect the crops" or "do field work"; fewer actions are better.
- A crop with signs of disease is checked today, never on a rainy day or later.${wateringNote()}`;

    const checkReport = (r: Report | null | undefined) =>
      r && findings.has('water') ? forgottenWatering(`${r.headline} ${r.summary}`, request.farm) : null;
    let report: Report;
    const review = await askFor({
      ...ctx,
      actor: 'core',
      phase: 'review',
      system: core,
      prompt: reviewPrompt('Ask a follow-up only if two findings contradict each other and the answer would change an action. Otherwise write the report.'),
      submit: SUBMIT_REVIEW,
      schema: reviewSchema,
      check: (r) => checkReport(r.report),
    });
    if (review.follow_up) {
      emit({ type: 'follow_up', ...review.follow_up });
      await delegate(review.follow_up.agent, review.follow_up.question, 'follow-up');
      report = await askFor({
        ...ctx,
        actor: 'core',
        phase: 'report',
        system: core,
        prompt: reviewPrompt(`You already asked ${review.follow_up.agent}: "${review.follow_up.question}". Write the final report now.`),
          submit: SUBMIT_REPORT,
        schema: reportSchema,
        check: checkReport,
      });
    } else {
      report = review.report!;
    }

    let actions = completeActions(report.actions, request.farm);
    if (findings.has('water')) actions = addMissedWatering(actions, request.farm, request.language);
    emit({
      type: 'report',
      report: { ...report, actions: applySafetyRules(byPriority(actions), request.farm), missing_data: missingData(request.farm, planned, request.language), failed_agents: [...failed], partial: false },
    });
  } catch (err) {
    if (signal.aborted) {
      emit({ type: 'error', code: 'STOPPED', message: 'The farm check was stopped or took too long.' });
    } else if (err instanceof ModelError) {
      emit({ type: 'error', code: err.code, message: err.message });
    } else {
      console.error('[IOTREX agents] Run failed:', err);
      emit({ type: 'error', code: 'INTERNAL_ERROR', message: 'The farm check stopped because of a server error.' });
    }
    // The report is always the last step, so reaching this point means none was sent.
    if (findings.size > 0) {
      emit({ type: 'report', report: partialReport(findings, planned.filter((id) => !findings.has(id)), missingData(request.farm, planned, request.language)) });
    }
  }
  emit({ type: 'finished', totals: trace.totals() });
}

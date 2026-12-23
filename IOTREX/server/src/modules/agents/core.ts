import { z } from 'zod';
import { AGENTS, HOUSE_RULES, languageRule, runAgent, runToolLoop, type AgentContext } from './agents.js';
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
import { RunTrace, type ActionResult, type FinalReport, type RunEvent } from './trace.js';

const strings = { type: 'array', items: { type: 'string' } };

const SUBMIT_PLAN: ToolDeclaration = {
  name: 'submit_plan',
  description: 'Choose the agents needed for this check and give each one a specific task.',
  parameters: {
    type: 'object',
    properties: {
      goal: { type: 'string' },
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
    title: { type: 'string' },
    reason: { type: 'string' },
    priority: { type: 'string', enum: ['high', 'medium', 'low'] },
    kind: {
      type: 'string',
      enum: ['schedule_irrigation', 'field_task', 'advice'],
      description: 'schedule_irrigation needs zone, date and duration_minutes. field_task needs zone, date and task_type.',
    },
    zone: { type: 'string', description: 'One zone such as Z1' },
    date: { type: 'string', description: 'YYYY-MM-DD, from today up to 7 days ahead' },
    duration_minutes: { type: 'number' },
    task_type: { type: 'string', enum: [...FIELD_TASK_TYPES] },
  },
  required: ['title', 'reason', 'priority', 'kind'],
};

const REPORT_PROPERTIES = {
  headline: { type: 'string', description: 'The most important message in one line' },
  summary: { type: 'string' },
  overall_risk: { type: 'string', enum: ['low', 'medium', 'high', 'unknown'] },
  conflicts_resolved: { ...strings, description: 'Where agents disagreed and what you decided; empty when they agreed' },
  actions: { type: 'array', maxItems: 3, items: ACTION_PARAMETERS, description: 'At most 3, most important first' },
  missing_data: strings,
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

const HEAVY_RAIN_MM = 10;
const DAY_MS = 86_400_000;

/** Fixed rules that no agent can talk its way around. The farmer still approves what is left. */
export function applySafetyRules(actions: ProposedAction[], farm: FarmSnapshot): ActionResult[] {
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
    if (rainMm >= HEAVY_RAIN_MM) return toAdvice('RAIN_EXPECTED');
    const slot = `${result.zone} ${result.date}`;
    if (booked.has(slot)) return toAdvice('ALREADY_SCHEDULED');
    booked.add(slot);
    return { ...result, duration_minutes: Math.min(120, Math.max(5, Math.round(minutes))) };
  });
}

function describeFindings(findings: Map<AgentId, Finding>, failed: Set<AgentId>): string {
  const done = [...findings].map(([id, finding]) => `${AGENTS[id].name} (${id}): ${JSON.stringify(finding)}`);
  const missing = [...failed].map((id) => `${AGENTS[id].name} (${id}): FAILED, no finding. Say that this part was not checked.`);
  return [...done, ...missing].join('\n');
}

const RISK_ORDER = ['unknown', 'low', 'medium', 'high'] as const;

/**
 * What the farmer still gets when Core cannot write its report. Everything is advice only, because
 * nobody has checked whether the agents contradict each other.
 */
export function partialReport(findings: Map<AgentId, Finding>, notChecked: AgentId[]): FinalReport {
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
    missing_data: [...new Set([...findings.values()].flatMap((f) => f.missing_data))].slice(0, 8),
    failed_agents: notChecked,
    partial: true,
  };
}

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
  const question = request.question || 'Do a full farm check. What should I do today and this week?';

  const delegate = async (agent: AgentId, task: string, phase: string) => {
    emit({ type: 'agent_started', agent, task });
    try {
      const finding = await runAgent(agent, task, describeFindings(findings, new Set()), phase, ctx);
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

    const plan: Plan = await runToolLoop({
      ...ctx,
      actor: 'core',
      phase: 'plan',
      system: `${core}\nYour team:\n${AGENT_IDS.map((id) => `- ${id}: ${AGENTS[id].role}`).join('\n')}
Pick only the agents the question needs; a full farm check needs all four. Water decisions also need weather.`,
      prompt: `Today is ${request.farm.today}. Zones: ${request.farm.zones.map((z) => `${z.ref} ${z.crop_name || 'no crop'}`).join(', ')}.
Data on file: weather ${request.farm.weather ? 'yes' : 'no'}, leaf scan ${request.farm.crop_scan ? 'yes' : 'no'}, soil report ${request.farm.soil ? 'yes' : 'no'}, waterings ${request.farm.irrigations.length}, expenses ${request.farm.expenses.length}.
The farmer asks: ${question}`,
      tools: [],
      submit: SUBMIT_PLAN,
      schema: planSchema,
    });
    const steps = plan.steps.filter((s, i) => plan.steps.findIndex((other) => other.agent === s.agent) === i);
    planned = steps.map((s) => s.agent);
    emit({ type: 'plan', plan: { ...plan, steps } });

    // Water waits for the others because it depends on the weather finding.
    const settled = await Promise.allSettled(steps.filter((s) => s.agent !== 'water').map((s) => delegate(s.agent, s.task, 'work')));
    const fatal = settled.find((r) => r.status === 'rejected');
    if (fatal) throw fatal.reason;
    for (const step of steps.filter((s) => s.agent === 'water')) await delegate(step.agent, step.task, 'work');
    if (findings.size === 0) throw new ModelError('MODEL_UNAVAILABLE', 'None of the agents could finish.');

    const reviewPrompt = (note: string) => `Today is ${request.farm.today}. The farmer asked: ${question}
Findings from your team:\n${describeFindings(findings, failed)}\n${note}
Settle disagreements, for example dry soil against rain on the way. Every action must follow from a finding.`;

    let report: Report;
    const review = await runToolLoop({
      ...ctx,
      actor: 'core',
      phase: 'review',
      system: core,
      prompt: reviewPrompt('Ask a follow-up only if two findings contradict each other and the answer would change an action. Otherwise write the report.'),
      tools: [],
      submit: SUBMIT_REVIEW,
      schema: reviewSchema,
    });
    if (review.follow_up) {
      emit({ type: 'follow_up', ...review.follow_up });
      await delegate(review.follow_up.agent, review.follow_up.question, 'follow-up');
      report = await runToolLoop({
        ...ctx,
        actor: 'core',
        phase: 'report',
        system: core,
        prompt: reviewPrompt(`You already asked ${review.follow_up.agent}: "${review.follow_up.question}". Write the final report now.`),
        tools: [],
        submit: SUBMIT_REPORT,
        schema: reportSchema,
      });
    } else {
      report = review.report!;
    }

    emit({
      type: 'report',
      report: { ...report, actions: applySafetyRules(report.actions, request.farm), failed_agents: [...failed], partial: false },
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
      emit({ type: 'report', report: partialReport(findings, planned.filter((id) => !findings.has(id))) });
    }
  }
  emit({ type: 'finished', totals: trace.totals() });
}

import { performance } from 'node:perf_hooks';
import type { ModelReply, TokenUsage } from './model.js';
import type { AgentId, Finding, Plan, Report } from './schemas.js';

export type Actor = AgentId | 'core';

export interface TraceCall extends TokenUsage {
  no: number;
  actor: Actor;
  phase: string;
  /** Milliseconds after the run started. */
  started_ms: number;
  latency_ms: number;
  wait_ms: number;
  retries: number;
  ok: boolean;
}

export interface TraceTotals extends TokenUsage {
  calls: number;
  /** Start to finish. Agents overlap, so this is not the sum of the call times. */
  latency_ms: number;
}

export interface ActionResult {
  title: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  kind: 'schedule_irrigation' | 'field_task' | 'advice';
  zone: string | null;
  date: string | null;
  duration_minutes: number | null;
  task_type: string | null;
  /** Set when a fixed safety rule turned a bookable action into advice. */
  safety_note: 'RAIN_EXPECTED' | 'ALREADY_SCHEDULED' | 'INCOMPLETE' | null;
}

export type FinalReport = Omit<Report, 'actions'> & { actions: ActionResult[];
  /** What the farmer can add to get better advice. */
  missing_data: string[];
  failed_agents: AgentId[];
  /** True when Core could not finish, so the agents' advice is listed without being compared. */
  partial: boolean;
};

export type RunEvent =
  | { type: 'started'; model: string }
  | { type: 'plan'; plan: Plan }
  | { type: 'agent_started'; agent: AgentId; task: string }
  | { type: 'agent_done'; agent: AgentId; finding: Finding }
  | { type: 'agent_failed'; agent: AgentId; message: string }
  | { type: 'follow_up'; agent: AgentId; question: string }
  | { type: 'tool'; actor: Actor; tool: string; ok: boolean }
  | { type: 'call'; call: TraceCall }
  | { type: 'report'; report: FinalReport }
  | { type: 'error'; code: string; message: string }
  | { type: 'finished'; totals: TraceTotals };

export class RunTrace {
  private readonly startedAt = performance.now();
  private readonly calls: TraceCall[] = [];
  private count = 0;

  constructor(readonly emit: (event: RunEvent) => void) {}

  async call(actor: Actor, phase: string, send: () => Promise<ModelReply>): Promise<ModelReply> {
    const no = ++this.count;
    const started = performance.now();
    const base = { no, actor, phase, started_ms: Math.round(started - this.startedAt) };
    try {
      const reply = await send();
      const { latency_ms, wait_ms, retries } = reply;
      this.add({ ...base, ...reply.usage, latency_ms, wait_ms, retries, ok: true });
      return reply;
    } catch (err) {
      this.add({
        ...base,
        input_tokens: 0,
        output_tokens: 0,
        thinking_tokens: 0,
        cached_tokens: 0,
        total_tokens: 0,
        latency_ms: Math.round(performance.now() - started),
        wait_ms: 0,
        retries: 0,
        ok: false,
      });
      throw err;
    }
  }

  tool(actor: Actor, tool: string, ok: boolean) {
    this.emit({ type: 'tool', actor, tool, ok });
  }

  totals(): TraceTotals {
    const total = (key: keyof TokenUsage) => this.calls.reduce((acc, c) => acc + c[key], 0);
    return {
      calls: this.calls.length,
      input_tokens: total('input_tokens'),
      output_tokens: total('output_tokens'),
      thinking_tokens: total('thinking_tokens'),
      cached_tokens: total('cached_tokens'),
      total_tokens: total('total_tokens'),
      latency_ms: Math.round(performance.now() - this.startedAt),
    };
  }

  private add(call: TraceCall) {
    this.calls.push(call);
    this.emit({ type: 'call', call });
  }
}

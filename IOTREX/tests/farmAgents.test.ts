import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyRunEvent, buildFarmSnapshot, EMPTY_RUN, streamFarmCheck, withZoneNames, zoneNamesOf, type RunEvent } from '@/lib/farmAgents';
import { agentsText } from '@/i18n/agents';
import hi from '@/i18n/hi';
import mr from '@/i18n/mr';
import type { FarmSummary } from '@/types/iotrex';

const farm = {
  id: 'f1', name: 'Secret Farm', state: 'Maharashtra', centroid: [73.8123, 20.0123],
  farmerProfile: { fullName: 'Secret Person', aadhaarNumber: '123412341234' },
  sections: [
    { id: 's1', name: 'North plot', cropName: 'Tomato', growthStage: 'Flowering', stageSource: 'farmer_confirmed', plantingDate: null, areaAcres: 1 },
    { id: 's2', name: 'South plot', cropName: 'Unassigned', growthStage: '', stageSource: 'date_estimated', plantingDate: '', areaAcres: 1 },
  ],
} as unknown as FarmSummary;
const expense = { id: 'e', farmId: 'f1', sectionName: 'North plot', cropName: '', date: '2026-12-01', category: 'Labour' as const, amount: 500, currency: 'INR', vendor: 'Secret Vendor', paymentMethod: 'UPI' as const, linkedActivityId: null, notes: 'Secret note' };
const records = { activities: [], irrigations: [], harvests: [], sales: [], expenses: [expense, { ...expense, currency: 'USD' }, { ...expense, farmId: 'other' }] };

beforeEach(() => localStorage.clear());

describe('farm agents', () => {
  it('sends no names, IDs or location to the AI', () => {
    const snapshot = buildFarmSnapshot(farm, records, null, 'INR');
    expect(JSON.stringify(snapshot)).not.toMatch(/Secret|1234|73\.8|North plot/);
    expect(snapshot.zones.map((z) => z.crop_name)).toEqual(['Tomato', '']);
    expect(snapshot.expenses).toHaveLength(1);
  });

  it('puts zone names back into the text', () => {
    expect(withZoneNames('Water Z1, not Z2 or Z9.', zoneNamesOf(farm))).toBe('Water North plot, not South plot or Z9.');
  });

  it('reads events that are split across network chunks', async () => {
    const text = '{"type":"started","model":"m"}\n{"type":"finished","totals":{"calls":0}}\n';
    const chunks = [text.slice(0, 10), text.slice(10, 40), text.slice(40)].map((c) => new TextEncoder().encode(c));
    const body = new ReadableStream({ start(c) { chunks.forEach((x) => c.enqueue(x)); c.close(); } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body }));
    const events: RunEvent[] = [];
    await streamFarmCheck({ question: '', language: 'en', farm: buildFarmSnapshot(farm, records, null, 'INR') }, 't', (e) => events.push(e), new AbortController().signal);
    vi.unstubAllGlobals();
    expect(events.map((e) => e.type)).toEqual(['started', 'finished']);
  });

  it('keeps an earlier finding when a follow-up fails', () => {
    const finding = { summary: 's', risk_level: 'low' as const, evidence: [], recommendation: 'r', missing_data: [] };
    let run = applyRunEvent(EMPTY_RUN, { type: 'agent_done', agent: 'water', finding });
    run = applyRunEvent(run, { type: 'agent_failed', agent: 'water', message: 'x' });
    expect(run.agents.water).toMatchObject({ status: 'failed', finding });
  });

  it('has the same texts in every language', () => {
    const keys = (value: object, path = ''): string[] =>
      Object.entries(value).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${path}${k}.`) : [path + k])).filter((k) => !k.startsWith('errors.'));
    expect(keys(hi.agents)).toEqual(keys(agentsText));
    expect(keys(mr.agents)).toEqual(keys(agentsText));
  });
});

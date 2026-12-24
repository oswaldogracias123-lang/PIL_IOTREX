import { getSupabase } from '@/lib/supabaseClient';

export const PUMP_NODE = 'main-node-1';
export const RUN_MINUTES = [5, 10, 20, 30] as const;

/** The board reports every 3 seconds, a little slower when its internet is slow. */
const OFFLINE_AFTER_MS = 20_000;
const CONFIRM_WITHIN_MS = 25_000;

export interface PumpReading {
  pumpOn: boolean;
  rain: boolean;
  /** Why the board stopped the pump itself. Empty on older firmware. */
  note: string;
  at: number;
}

export interface PumpRequest {
  on: boolean;
  sentAt: number;
  stopAt: number;
}

export type PumpState = 'offline' | 'switching' | 'unconfirmed' | 'on' | 'off';

/** What the screen may claim. "On" is only ever shown when the board itself reports it. */
export function pumpState(reading: PumpReading | null, request: PumpRequest | null, now: number): PumpState {
  if (!reading || now - reading.at > OFFLINE_AFTER_MS) return 'offline';
  if (request && reading.pumpOn !== request.on) {
    const age = now - request.sentAt;
    // The board ends a run by itself, so an old "on" request and a stopped pump belong together.
    if (age < CONFIRM_WITHIN_MS) return 'switching';
    if (!request.on || (!reading.note && now < request.stopAt)) return 'unconfirmed';
  }
  return reading.pumpOn ? 'on' : 'off';
}

export type PumpProblem = 'login' | 'not_owner' | 'not_set_up' | 'failed';

export async function readPump(): Promise<PumpReading | null> {
  const supabase = await getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('iotrex_live_telemetry')
    .select('payload, created_at')
    .eq('node_id', PUMP_NODE)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const payload = data.payload as { pump_on?: boolean; rain_detected?: boolean; pump_note?: string };
  return {
    pumpOn: payload.pump_on === true,
    rain: payload.rain_detected === true,
    note: payload.pump_note ?? '',
    at: Date.parse(data.created_at as string),
  };
}

export async function switchPump(on: boolean, minutes: number): Promise<PumpRequest | PumpProblem> {
  const supabase = await getSupabase().catch(() => undefined);
  if (supabase === undefined) return 'failed';
  if (!supabase) return 'not_set_up';
  const sentAt = Date.now();
  const { data, error } = await supabase.rpc('iotrex_set_pump', { p_node: PUMP_NODE, p_on: on, p_minutes: minutes });
  if (!error) return { on, sentAt, stopAt: Date.parse((data as { stop_at: string }).stop_at) };
  if (error.code === 'PGRST202') return 'not_set_up';
  if (error.message.includes('NOT_OWNER')) return 'not_owner';
  if (error.code === '42501' || error.code === 'PGRST301') return 'login';
  return 'failed';
}

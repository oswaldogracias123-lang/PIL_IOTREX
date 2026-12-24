import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CloudRain, Loader2, Power, WifiOff } from 'lucide-react';
import { SpotlightCard } from '@/components/ui/craft';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { PUMP_NODE, pumpState, readPump, RUN_MINUTES, switchPump, type PumpProblem, type PumpRequest, type PumpState } from '@/lib/pump';
import { cn } from '@/lib/utils';

const STATE_TEXT: Record<PumpState, string> = {
  offline: 'Not connected',
  switching: 'Switching…',
  unconfirmed: 'No answer',
  on: 'Running',
  off: 'Off',
};

const PROBLEM_TEXT: Record<Exclude<PumpProblem, 'login'>, string> = {
  not_owner: 'Your account is not allowed to switch this pump. Add it to iotrex_node_owners in Supabase.',
  not_set_up: 'Pump control is not set up yet. Run migration 010 in Supabase first.',
  failed: 'The command could not be sent. Check your internet and try again.',
};

const NOTE_TEXT: Record<string, string> = {
  rain: 'The board stopped the pump because the rain sensor is wet.',
  timer: 'The pump stopped because the time was up.',
  link_lost: 'The board stopped the pump because it lost its internet connection.',
};

/** Manual switch for the real pump on the ESP32 main node. */
export function PumpControlCard() {
  const { accessToken } = useAuth();
  const [minutes, setMinutes] = useState<number>(10);
  const [request, setRequest] = useState<PumpRequest | null>(null);
  const [problem, setProblem] = useState<PumpProblem | null>(null);
  const [sending, setSending] = useState(false);

  const { data: reading = null, dataUpdatedAt, errorUpdatedAt } = useQuery({
    queryKey: ['pump', PUMP_NODE],
    // Null is a valid answer (no board yet), but a failed request must not look like a fresh one.
    queryFn: readPump,
    refetchInterval: 3000,
    retry: false,
  });
  const state = pumpState(reading, request, Math.max(dataUpdatedAt, errorUpdatedAt));
  const rain = state !== 'offline' && reading?.rain === true;
  const canStop = state !== 'off';

  const send = async (on: boolean) => {
    setSending(true);
    setProblem(null);
    const result = await switchPump(on, minutes);
    setSending(false);
    if (typeof result === 'string') setProblem(result);
    else setRequest(result);
  };

  return (
    <SpotlightCard className="p-5">
      <div className="space-y-3" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 transition-colors',
              state === 'on' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-[#F4F5F2] text-muted-foreground ring-[#EAEBE6]'
            )}
          >
            {state === 'offline' ? <WifiOff className="h-5 w-5" /> : state === 'switching' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Power className="h-5 w-5" />}
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Water Pump</p>
            <p className="font-display text-xl font-bold tracking-tight text-foreground">{STATE_TEXT[state]}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Run for
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              className="h-9 rounded-full border border-border bg-white px-3 text-sm font-medium text-foreground"
            >
              {RUN_MINUTES.map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </label>
          <Button
            type="button"
            className="h-9 rounded-full bg-emerald-700 px-5 text-white hover:bg-emerald-800"
            disabled={!accessToken || sending || state !== 'off' || rain}
            onClick={() => void send(true)}
          >
            Turn on
          </Button>
          <Button
            type="button"
            variant={canStop ? 'destructive' : 'outline'}
            className="h-9 rounded-full px-5"
            // Stays usable whenever the pump might be running, also when the board is silent.
            disabled={!accessToken || sending || !canStop}
            onClick={() => void send(false)}
          >
            Turn off
          </Button>
        </div>
      </div>

      {!accessToken || problem === 'login' ? (
        <p className="text-xs text-amber-900">
          <Link to="/login" className="font-semibold underline">Log in</Link> to switch the pump.
        </p>
      ) : null}
      {problem && problem !== 'login' ? <p role="alert" className="text-xs font-medium text-red-700">{PROBLEM_TEXT[problem]}</p> : null}
      {rain ? (
        <p className="flex items-center gap-1.5 text-xs text-sky-800">
          <CloudRain className="h-3.5 w-3.5 shrink-0" /> The rain sensor is wet, so the pump cannot start. If it is dry outside, check the sensor.
        </p>
      ) : null}
      {state === 'offline' ? (
        <p className="text-xs text-muted-foreground">
          The pump board is not sending data. If the pump was running, it stops by itself after 30 seconds without a connection.
        </p>
      ) : null}
      {state === 'unconfirmed' ? (
        <p role="alert" className="text-xs font-medium text-red-700">
          The board did not confirm this. Check the pump itself, and that the board has the latest firmware.
        </p>
      ) : null}
      {state === 'off' && !rain && reading && NOTE_TEXT[reading.note] ? <p className="text-xs text-muted-foreground">{NOTE_TEXT[reading.note]}</p> : null}
      {state === 'on' && request?.on ? (
        <p className="text-xs text-muted-foreground">
          Stops by itself at {new Date(request.stopAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
        </p>
      ) : null}
      </div>
    </SpotlightCard>
  );
}

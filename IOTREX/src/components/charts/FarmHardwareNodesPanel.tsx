import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  CloudRain,
  Droplets,
  Flame,
  Gauge,
  IdCard,
  Info,
  ShieldCheck,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DualWaveAreaChart, FrostedChartTooltip, PeakSplineAreaChart } from '@/components/charts/FarmCharts';
import { BOTANICAL_PALETTE, SliderProgressBar } from '@/components/charts/Gauges';
import { PumpControlCard } from '@/components/common/PumpControlCard';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SpotlightCard } from '@/components/ui/craft';
import { isLive, readMainHistory, readSensors, readZoneHistory } from '@/lib/sensors';
import type { FarmHardwareConfig, FarmSummary } from '@/types/iotrex';
import { cn } from '@/lib/utils';

interface FarmHardwareNodesPanelProps {
  farm: FarmSummary;
  selectedZoneIndex?: number | null;
  weather?: unknown;
  tempUnit?: 'C' | 'F';
  compact?: boolean;
}

function defaultHardwareForFarm(farm: FarmSummary): FarmHardwareConfig {
  return {
    mainNode: {
      enabled: true,
      priceInr: 750,
      rainSensor: true,
      waterPump: true,
      turbidity: false,
      tds: false,
      phLevel: false,
    },
    subMainNodes: farm.sections.map((sec, idx) => ({
      zoneIndex: idx,
      zoneName: sec.name,
      enabled: true,
      dht11: true,
      mq135: true,
      soilMoistureV02: true,
      mq2: true,
    })),
  };
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const lastSeen = (at: number) =>
  new Date(at).toDateString() === new Date().toDateString()
    ? clock(at)
    : new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** "Live" only while the board keeps reporting. An older value always shows when it was measured. */
function ReadingBadge({ reading, now }: { reading: { at: number } | null | undefined; now: number }) {
  const live = isLive(reading, now);
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1',
        live
          ? 'bg-emerald-50 text-emerald-800 ring-emerald-200/80'
          : reading
            ? 'bg-amber-50 text-amber-800 ring-amber-200/80'
            : 'bg-zinc-100 text-zinc-600 ring-zinc-200'
      )}
    >
      {live ? 'Live' : reading ? `Last seen ${lastSeen(reading.at)}` : 'No data'}
    </span>
  );
}

function RawValueCard({
  icon,
  label,
  raw,
  reading,
  now,
}: {
  icon: ReactNode;
  label: string;
  raw: number | null | undefined;
  reading: { at: number } | null | undefined;
  now: number;
}) {
  return (
    <SpotlightCard className="justify-between gap-3 p-5">
      <div className="flex items-center justify-between">
        {icon}
        <ReadingBadge reading={reading} now={now} />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground tabular-nums">{raw ?? '—'}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Raw sensor value, not calibrated</p>
      </div>
    </SpotlightCard>
  );
}

export function FarmHardwareNodesPanel({
  farm,
  selectedZoneIndex = null,
  tempUnit = 'C',
  compact = false,
}: FarmHardwareNodesPanelProps) {
  const hw = farm.hardwareConfig ?? defaultHardwareForFarm(farm);
  const profile = farm.farmerProfile;

  const toTemp = (c: number) => Math.round((tempUnit === 'F' ? (c * 9) / 5 + 32 : c) * 10) / 10;
  const tempSuffix = tempUnit === 'F' ? '°F' : '°C';

  // Saved farms count zoneIndex from 1 and others from 0, so a zone is known by its place in the list.
  const activeSubNodes = useMemo(
    () => hw.subMainNodes.map((n, position) => ({ ...n, position })).filter((n) => n.enabled),
    [hw.subMainNodes]
  );

  const visibleSubNodes = useMemo(() => {
    if (selectedZoneIndex !== null && selectedZoneIndex >= 0) {
      const match = activeSubNodes.find((n) => n.position === selectedZoneIndex);
      return match ? [match] : activeSubNodes;
    }
    return activeSubNodes;
  }, [activeSubNodes, selectedZoneIndex]);

  const hasWaterAddons = hw.mainNode.enabled && (hw.mainNode.turbidity || hw.mainNode.tds || hw.mainNode.phLevel);
  const hasSensors = hw.mainNode.enabled || visibleSubNodes.length > 0;

  const { data: sensors, dataUpdatedAt, errorUpdatedAt, isPending, isError } = useQuery({
    queryKey: ['sensors', 'latest'],
    queryFn: readSensors,
    enabled: hasSensors,
    refetchInterval: 5000,
    retry: false,
  });
  // A failed request also moves the clock on, so old values stop counting as live.
  const now = Math.max(dataUpdatedAt, errorUpdatedAt);
  const main = sensors?.main ?? null;

  const zoneMetrics = visibleSubNodes.map((node) => ({
    position: node.position,
    zone: node.zoneName,
    gasEnabled: node.mq2,
    // Zone boards number themselves from 1.
    reading: sensors?.zones.find((z) => z.zone === node.position + 1) ?? null,
  }));
  const soilBars = zoneMetrics.flatMap((z) =>
    z.reading && z.reading.soilPct !== null && isLive(z.reading, now) ? [{ zone: z.zone, soilMoisture: z.reading.soilPct }] : []
  );

  // The charts follow one zone: the selected one, otherwise the first that has a board.
  const chartZone = zoneMetrics.find((z) => z.reading) ?? zoneMetrics[0];
  const anyGasEnabled = chartZone?.gasEnabled ?? false;
  const { data: zoneHistory = [], isError: zoneHistoryFailed } = useQuery({
    queryKey: ['sensors', 'zone-history', chartZone?.reading?.zone],
    queryFn: () => readZoneHistory(chartZone!.reading!.zone),
    enabled: !compact && Boolean(chartZone?.reading),
    refetchInterval: 5 * 60_000,
    retry: false,
  });
  const { data: mainHistory = [], isError: mainHistoryFailed } = useQuery({
    queryKey: ['sensors', 'main-history'],
    queryFn: readMainHistory,
    enabled: !compact && hasWaterAddons,
    refetchInterval: 5 * 60_000,
    retry: false,
  });

  const climateTrend = zoneHistory.flatMap((r) =>
    r.soilPct !== null && r.tempC !== null ? [{ time: clock(r.at), soilMoisture: r.soilPct, temp: toTemp(r.tempC) }] : []
  );
  const airTrend = zoneHistory.flatMap((r) =>
    r.airRaw !== null && r.gasRaw !== null ? [{ time: clock(r.at), airQuality: r.airRaw, gasLevel: r.gasRaw }] : []
  );
  const water = hw.mainNode.tds
    ? { key: 'tdsRaw' as const, label: 'Water Purity', color: '#4f46e5' }
    : hw.mainNode.turbidity
      ? { key: 'turbidityRaw' as const, label: 'Water Clarity', color: '#0284c7' }
      : { key: 'phRaw' as const, label: 'Water pH', color: '#16a34a' };
  const waterTrend = mainHistory.flatMap((r) => {
    const value = r[water.key];
    return value !== null ? [{ time: clock(r.at), value }] : [];
  });
  const emptyChart = (failed: boolean) =>
    failed
      ? { emptyTitle: 'Readings could not be loaded', emptySubtitle: 'Check your internet connection.' }
      : { emptyTitle: 'No sensor readings yet', emptySubtitle: 'Nothing arrived from this board in the last 24 hours.' };

  const hasProfileInfo = Boolean(
    profile &&
      (profile.fullName ||
        profile.aadhaarNumber ||
        profile.pmKisanId ||
        profile.kccNumber ||
        profile.landRecordNumber ||
        profile.farmerPhotoDataUrl)
  );

  const maskedAadhaar = profile?.aadhaarNumber
    ? `XXXX-XXXX-${profile.aadhaarNumber.replace(/\D/g, '').slice(-4) || 'XXXX'}`
    : null;

  return (
    <div className="space-y-5">
      {hw.mainNode.enabled ? <PumpControlCard /> : null}

      {hasSensors && !isPending && (isError || (!main && !sensors?.zones.length)) ? (
        <p role="status" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {isError
              ? 'The sensor readings could not be loaded. Check your internet connection. Trying again every few seconds.'
              : 'No sensor readings have arrived yet. Check that the main board has power and Wi-Fi.'}
          </span>
        </p>
      ) : null}

      {/* SECTION 1: INDIVIDUAL FARM WATER & FIELD CONTROL CARDS */}
      {hw.mainNode.enabled ? (
        <div className="space-y-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">Farm Water &amp; Climate Controls</h2>
            <p className="text-xs text-muted-foreground">Farm-wide rain and water readings from the main board</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            {/* Individual Card 1: Rain Status */}
            <SpotlightCard className="justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 ring-1 ring-sky-200/70">
                  <CloudRain className="h-5 w-5" />
                </div>
                <ReadingBadge reading={main} now={now} />
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Rain Status</p>
                <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground">{main ? (main.rain ? 'Rain' : 'Dry') : '—'}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">Raw sensor value: {main?.rainRaw ?? '—'}</p>
              </div>
            </SpotlightCard>

            {hw.mainNode.turbidity ? (
              <RawValueCard
                icon={
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200/70">
                    <Droplets className="h-5 w-5" />
                  </div>
                }
                label="Water Clarity"
                raw={main?.turbidityRaw}
                reading={main}
                now={now}
              />
            ) : null}
            {hw.mainNode.tds ? (
              <RawValueCard
                icon={
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70">
                    <Gauge className="h-5 w-5" />
                  </div>
                }
                label="Water Purity"
                raw={main?.tdsRaw}
                reading={main}
                now={now}
              />
            ) : null}
            {hw.mainNode.phLevel ? (
              <RawValueCard
                icon={
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
                    <Activity className="h-5 w-5" />
                  </div>
                }
                label="Water pH"
                raw={main?.phRaw}
                reading={main}
                now={now}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {/* SECTION 2: INDIVIDUAL ZONE FIELD CONDITION CARDS */}
      {zoneMetrics.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Zone Field Conditions ({zoneMetrics.length} {zoneMetrics.length === 1 ? 'Zone' : 'Zones'})
              </h2>
              <p className="text-xs text-muted-foreground">
                Soil moisture, temperature, humidity, and air quality from each zone board
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {zoneMetrics.map((z, idx) => (
              <SpotlightCard key={z.position} className="gap-4 p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3 w-3 rounded-full ring-4 ring-emerald-50"
                      style={{ backgroundColor: BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length] }}
                    />
                    <h3 className="font-display text-base font-bold text-foreground">{z.zone}</h3>
                  </div>
                  <ReadingBadge reading={z.reading} now={now} />
                </div>

                {/* Soil Moisture Featured Bar */}
                <SliderProgressBar
                  label="Soil Moisture"
                  valueText={z.reading?.soilPct != null ? `${z.reading.soilPct}%` : '—'}
                  percent={z.reading?.soilPct ?? 0}
                  color="#0284c7"
                />

                {/* Clean Individual Metric Tiles inside Zone Card */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-[#F4F5F2] p-3">
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Thermometer className="h-3 w-3 text-orange-500" />
                      <span>Temp</span>
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {z.reading?.tempC != null ? `${toTemp(z.reading.tempC)}${tempSuffix}` : '—'}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F4F5F2] p-3">
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Droplets className="h-3 w-3 text-sky-600" />
                      <span>Humidity</span>
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {z.reading?.humidityPct != null ? `${Math.round(z.reading.humidityPct)}%` : '—'}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F4F5F2] p-3">
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Wind className="h-3 w-3 text-emerald-700" />
                      <span>Air</span>
                    </div>
                    <p className="mt-1 font-display text-sm font-bold text-foreground tabular-nums">
                      {z.reading?.airRaw ?? '—'} <span className="text-[10px] font-normal text-muted-foreground">raw</span>
                    </p>
                  </div>
                </div>

                {z.gasEnabled ? (
                  <div className="flex items-center justify-between rounded-2xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-amber-900">
                      <Flame className="h-3.5 w-3.5 text-amber-600" /> Smoke &amp; Gas
                    </span>
                    <span className="font-display font-bold text-amber-900 tabular-nums">
                      {z.reading?.gasRaw ?? '—'} <span className="text-[10px] font-normal">raw</span>
                    </span>
                  </div>
                ) : null}
              </SpotlightCard>
            ))}
          </div>
        </div>
      ) : null}

      {/* SECTION 3: FARMER KYC CARD (Only if filled during registration) */}
      {hasProfileInfo && profile ? (
        <SpotlightCard className="p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {profile.farmerPhotoDataUrl ? (
                <img
                  src={profile.farmerPhotoDataUrl}
                  alt={profile.fullName || 'Farmer'}
                  className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-emerald-700/25"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-display text-sm font-bold text-white">
                  {(profile.fullName || farm.name).slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="flex items-center gap-1.5 font-display text-base font-bold text-foreground">
                  <IdCard className="h-4 w-4 text-primary" />
                  {profile.fullName || 'Registered Farmer'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[profile.mobileNumber, profile.village].filter(Boolean).join(' · ') || 'Verified Farm Profile'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {maskedAadhaar ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 ring-1 ring-emerald-200/80 tabular-nums">
                  <ShieldCheck className="h-3.5 w-3.5" /> Aadhaar: {maskedAadhaar}
                </span>
              ) : null}
              {profile.pmKisanId ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  PM-KISAN: {profile.pmKisanId}
                </span>
              ) : null}
              {profile.kccNumber ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  KCC: {profile.kccNumber}
                </span>
              ) : null}
              {profile.landRecordNumber ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  7-12 / Khasra: {profile.landRecordNumber}
                </span>
              ) : null}
              {profile.soilHealthCardId ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  Soil Card: {profile.soilHealthCardId}
                </span>
              ) : null}
            </div>
          </div>
        </SpotlightCard>
      ) : null}

      {/* SECTION 4: INDIVIDUAL FIELD CONDITION CHARTS (Clean farmer labels, zero hardware jargon) */}
      {!compact && zoneMetrics.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Chart 1: Soil Moisture by Zone */}
          <SpotlightCard className="lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Droplets className="h-4 w-4 text-sky-600" /> Soil Moisture by Zone (%)
              </CardTitle>
              <CardDescription className="text-xs">
                Zones that are reporting now
              </CardDescription>
            </CardHeader>
            <CardContent>
              {soilBars.length === 0 ? (
                <p className="flex h-[220px] items-center justify-center text-center text-sm text-muted-foreground">
                  No zone board is reporting soil moisture now.
                </p>
              ) : (
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={soilBars} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#EAEBE6" />
                    <XAxis dataKey="zone" tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} width={40} tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} unit="%" />
                    <Tooltip content={<FrostedChartTooltip valueSuffix="%" />} />
                    <Bar dataKey="soilMoisture" name="Soil Moisture" radius={[10, 10, 0, 0]} maxBarSize={38}>
                      {soilBars.map((entry, idx) => (
                        <Cell key={entry.zone} fill={BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              )}
            </CardContent>
          </SpotlightCard>

          {/* Chart 2: Soil Moisture & Temperature Trend (24h) */}
          <SpotlightCard className="lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Thermometer className="h-4 w-4 text-orange-600" /> Soil Moisture &amp; Temperature (24h)
              </CardTitle>
              <CardDescription className="text-xs">
                {chartZone?.zone}, one reading every two hours
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DualWaveAreaChart
                data={climateTrend}
                {...emptyChart(zoneHistoryFailed)}
                xKey="time"
                primaryKey="soilMoisture"
                primaryLabel="Soil Moisture (%)"
                secondaryKey="temp"
                secondaryLabel={`Temperature (${tempSuffix})`}
                height={220}
              />
            </CardContent>
          </SpotlightCard>

          {/* Chart 3: Air Quality (+ Smoke Safety ONLY if enabled) */}
          <SpotlightCard className={cn(hasWaterAddons ? 'lg:col-span-6' : 'lg:col-span-12')}>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Wind className="h-4 w-4 text-emerald-700" />
                {anyGasEnabled ? 'Air Quality & Smoke (raw)' : 'Field Air Quality (raw)'}
              </CardTitle>
              <CardDescription className="text-xs">
                {chartZone?.zone}, raw sensor values that are not calibrated to ppm
              </CardDescription>
            </CardHeader>
            <CardContent>
              {anyGasEnabled ? (
                <DualWaveAreaChart
                  data={airTrend}
                  {...emptyChart(zoneHistoryFailed)}
                  xKey="time"
                  primaryKey="airQuality"
                  primaryLabel="Air Quality (raw)"
                  secondaryKey="gasLevel"
                  secondaryLabel="Smoke & Gas (raw)"
                  height={210}
                />
              ) : (
                <PeakSplineAreaChart
                  data={airTrend}
                  {...emptyChart(zoneHistoryFailed)}
                  xKey="time"
                  yKey="airQuality"
                  seriesLabel="Air Quality"
                  strokeColor="#15803d"
                  height={210}
                />
              )}
            </CardContent>
          </SpotlightCard>

          {/* Chart 4: Water Quality (ONLY if optional water add-ons enabled) */}
          {hasWaterAddons ? (
            <SpotlightCard className="lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  <Gauge className="h-4 w-4 text-indigo-600" /> Irrigation Water Quality (raw)
                </CardTitle>
                <CardDescription className="text-xs">
                  {water.label}, raw sensor values that are not calibrated
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PeakSplineAreaChart
                  data={waterTrend}
                  {...emptyChart(mainHistoryFailed)}
                  xKey="time"
                  yKey="value"
                  seriesLabel={water.label}
                  strokeColor={water.color}
                  height={210}
                />
              </CardContent>
            </SpotlightCard>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
